// Runs on CloudFront before anything else. Opening https://<address>/?key=<key> once lets a browser in.
function handler(event) {
  var request = event.request;
  var key = '${key}';
  if (request.cookies.dev_key && request.cookies.dev_key.value === key) return request;
  if (request.querystring.key && request.querystring.key.value === key) {
    return {
      statusCode: 302,
      statusDescription: 'Found',
      headers: { location: { value: '/' }, 'cache-control': { value: 'no-store' } },
      cookies: { dev_key: { value: key, attributes: 'Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax' } },
    };
  }
  return { statusCode: 403, statusDescription: 'Forbidden', body: 'Developers only' };
}
