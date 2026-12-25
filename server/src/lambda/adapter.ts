import { IncomingMessage, ServerResponse, type IncomingHttpHeaders, type RequestListener } from 'node:http';
import type { Socket } from 'node:net';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

/** Lambda refuses a longer answer, counted as the JSON it is packed in. */
const LONGEST_ANSWER = 6 * 1024 * 1024 - 1024;
/** What proxies say about the visitor. Only the address given to `answerEvent` counts. */
const FROM_PROXIES = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-real-ip'];

/** The gateway decodes the path. Encoded again, nothing in it can start a query or break the line. */
const pathOf = (path: string): string => path.replace(/[^\x21-\x7e]+|[?#]/g, (part) => encodeURIComponent(part));

function requestOf(event: APIGatewayProxyEventV2, address: string, host: string): IncomingMessage {
  const socket = { remoteAddress: address, encrypted: true, readable: false, writable: true, destroy: () => {} };
  const req = new IncomingMessage(socket as unknown as Socket);
  const headers: IncomingHttpHeaders = { ...event.headers, host };
  for (const name of [...FROM_PROXIES, 'content-length', 'transfer-encoding']) delete headers[name];
  if (event.cookies?.length) headers.cookie = event.cookies.join('; ');
  const body = Buffer.from(event.body ?? '', event.isBase64Encoded ? 'base64' : 'utf8');
  if (body.length > 0) headers['content-length'] = String(body.length);
  Object.assign(req, {
    method: event.requestContext.http.method,
    url: pathOf(event.rawPath) + (event.rawQueryString ? `?${event.rawQueryString}` : ''),
    headers,
    httpVersion: '1.1',
    complete: true,
  });
  if (body.length > 0) req.push(body);
  req.push(null);
  return req;
}

function resultOf(res: ServerResponse, body: Buffer): APIGatewayProxyStructuredResultV2 {
  const headers: Record<string, string> = {};
  const { 'set-cookie': cookies = [], 'content-length': _length, ...rest } = res.getHeaders();
  for (const [name, value] of Object.entries(rest)) if (value !== undefined) headers[name] = [value].flat().join(', ');
  const isText = !headers['content-encoding'] && /^(text\/|application\/json)/.test(headers['content-type'] ?? '');
  const result: APIGatewayProxyStructuredResultV2 = {
    statusCode: res.statusCode,
    headers,
    cookies: [cookies].flat().map(String),
    body: body.toString(isText ? 'utf8' : 'base64'),
    isBase64Encoded: !isText,
  };
  // Quotes and line breaks grow in the JSON, never to more than six times
  if (body.length * 6 < LONGEST_ANSWER || Buffer.byteLength(JSON.stringify(result)) < LONGEST_ANSWER) return result;
  console.error(`[http] answer too long: ${body.length} bytes`);
  return refusal(503, 'UNAVAILABLE');
}

export const refusal = (statusCode: number, code: string): APIGatewayProxyStructuredResultV2 => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  body: JSON.stringify({ ok: false, code }),
});

/** Lets an Express app answer one request of the API Gateway (payload version 2). */
export function answerEvent(
  app: RequestListener, event: APIGatewayProxyEventV2, address: string, host: string
): Promise<APIGatewayProxyStructuredResultV2> {
  return new Promise((done) => {
    const req = requestOf(event, address, host);
    const res = new ServerResponse(req);
    const parts: Buffer[] = [];
    const take = (chunk: unknown, encoding: unknown) => {
      if (typeof chunk === 'string') parts.push(Buffer.from(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8'));
      else if (chunk instanceof Uint8Array) parts.push(Buffer.from(chunk));
    };
    // On the object itself, because Express changes the class of its answers
    Object.assign(res, {
      write(chunk: unknown, encoding?: unknown) {
        take(chunk, encoding);
        return true;
      },
      end(chunk?: unknown, encoding?: unknown) {
        if (res.finished) return res;
        take(chunk, encoding);
        if (!res.headersSent) res.writeHead(res.statusCode);
        res.finished = true;
        res.emit('finish');
        done(resultOf(res, req.method === 'HEAD' ? Buffer.alloc(0) : Buffer.concat(parts)));
        return res;
      },
    });
    app(req, res);
  });
}
