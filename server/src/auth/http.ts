import { gzipSync } from 'node:zlib';
import type { IncomingHttpHeaders } from 'node:http';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import type { OnlineError, OnlineFailure } from '@kammelhom/engine';
import { config } from '../config.js';
import type { Session, Sessions, SessionUser } from './sessions.js';

// --- Cookies ---

const isHttps = config.publicUrl.startsWith('https:');
/** Browsers accept `__Host-` cookies only over https and only from this exact site. */
const cookieName = (name: string) => (isHttps ? `__Host-${name}` : name);

export function readCookie(headers: IncomingHttpHeaders, name: string): string | undefined {
  const start = `${cookieName(name)}=`;
  const found = headers.cookie?.split(';').find((c) => c.trimStart().startsWith(start));
  return found?.trim().slice(start.length);
}

const cookieOptions: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: isHttps, path: '/' };

export function setCookie(res: Response, name: string, value: string, maxAgeMs: number): void {
  res.cookie(cookieName(name), value, { ...cookieOptions, maxAge: maxAgeMs });
}

export function clearCookie(res: Response, name: string): void {
  res.clearCookie(cookieName(name), cookieOptions);
}

export const setSessionCookie = (res: Response, token: string): void =>
  setCookie(res, 'session', token, 30 * 86_400_000);

// --- Where a request comes from ---

/**
 * Cookies are sent along with requests that other sites cause, so those must be refused. Browsers name
 * the site in `Origin` on every changing request and WebSocket; only other programs leave it out.
 */
export function isAllowedOrigin({ origin, host }: IncomingHttpHeaders): boolean {
  if (origin === undefined) return true;
  // Vite and tunnels in front of a development server change the host
  if (config.nodeEnv === 'development') return true;
  if (origin === config.publicUrl) return true;
  if (config.discordClientId && origin === `https://${config.discordClientId}.discordsays.com`) return true;
  return origin === `http://${host}` || origin === `https://${host}`;
}

export const checkOrigin: RequestHandler = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || isAllowedOrigin(req.headers)) next();
  else fail(res, 'NOT_ALLOWED');
};

/** A page of this site to go back to. Whatever could lead elsewhere becomes the start page. */
export const localPath = (to: unknown): string =>
  typeof to === 'string' && to.length <= 500 && /^\/(?![/\\])[\x21-\x5b\x5d-\x7e]*$/.test(to) && !/^\/(api|server)\//i.test(to) ? to : '/';

// --- Answers ---

const HTTP_STATUS: Partial<Record<OnlineError, number>> = {
  SIGN_IN_REQUIRED: 401,
  NOT_ALLOWED: 403,
  FRESH_SIGN_IN: 403,
  PAUSED: 403,
  NOT_FOUND: 404,
  USED_BY_OTHER: 409,
  NAME_TAKEN: 409,
  ALREADY_DONE: 409,
  LAST_METHOD: 409,
  LIMIT: 429,
  NOT_CONFIGURED: 503,
  UNAVAILABLE: 503,
};

export function fail(res: Response, code: OnlineError, retryAt?: number): void {
  res.status(HTTP_STATUS[code] ?? 400).json({ ok: false, code, retryAt } satisfies OnlineFailure);
}

/** Express 4 does not notice when an async handler fails. */
export const handle =
  (handler: (req: Request, res: Response, next: () => void) => Promise<void>): RequestHandler =>
  (req, res, next) => {
    handler(req, res, next).catch((err: unknown) => {
      console.error(`[http] ${req.method} ${req.path} failed`, err);
      if (!res.headersSent) fail(res, 'UNAVAILABLE');
    });
  };

// --- Who asks ---

const sessionsOfRequests = new WeakMap<Request, Session>();

export const bearerOf = (req: Request): string | undefined => req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
export const sessionOf = (req: Request): Session | undefined => sessionsOfRequests.get(req);
/** The player behind a request, or undefined. Guests count too: look at `kind`. */
export const playerOf = (req: Request): SessionUser | undefined => sessionOf(req)?.user;

/** Looks up the session. In the Discord Activity it comes in a header, because cookies do not work there. */
export const findSession = (sessions: Sessions): RequestHandler =>
  handle(async (req, _res, next) => {
    const token = bearerOf(req) ?? readCookie(req.headers, 'session');
    const session = token ? await sessions.verify(token) : null;
    if (session) sessionsOfRequests.set(req, session);
    next();
  });

/** Nothing in front of the servers packs answers, so a long one does it here. */
export function sendLarge(req: Request, res: Response, answer: object): void {
  if (!req.acceptsEncodings('gzip')) return void res.json(answer);
  res.setHeader('Content-Encoding', 'gzip');
  res.setHeader('Vary', 'Accept-Encoding');
  res.type('json').send(gzipSync(JSON.stringify(answer)));
}
