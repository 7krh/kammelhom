// Runs on CloudFront before anything else. Developers enter dev with a pass from the real site (server/src/auth/developers.ts).
// The key opens the door without that, for the pipeline and for when the real site is down. Discord maps /dev to
// this address without it; <address>/activity-<key> still opens the door too. Only this function may set x-dev-door.
function handler(event) {
  var request = event.request;
  var key = '${key}';
  var awake = ${awake};
  var host = '${host}';
  var inside = '/activity-' + key;
  var fromDiscord = key && (request.uri === inside || request.uri.indexOf(inside + '/') === 0);
  if (!awake) {
    return {
      statusCode: 503,
      statusDescription: 'Asleep',
      headers: { 'content-type': { value: 'text/html; charset=utf-8' }, 'cache-control': { value: 'no-store' } },
      body: '<!doctype html><meta name="viewport" content="width=device-width"><title>Kammelhom</title><body style="display:grid;place-items:center;min-height:90vh;font:20px sans-serif;background:#dcc9a3;color:#3a2f27"><p>Kammelhom is asleep right now.</p>',
    };
  }
  delete request.headers['x-dev-door'];
  // Pages opened at www or the old address move to the domain. Inside Discord (frame_id) they must stay in the frame
  var accept = request.headers.accept ? request.headers.accept.value : '';
  if (host && request.headers.host.value !== host && request.method === 'GET' && accept.indexOf('text/html') !== -1 && !fromDiscord && !request.querystring.frame_id) {
    var query = request.rawQueryString();
    return {
      statusCode: 302,
      statusDescription: 'Found',
      headers: { location: { value: 'https://' + host + request.uri + (query ? '?' + query : '') }, 'cache-control': { value: 'no-store' } },
    };
  }
  if (!key) return request;
  if (fromDiscord) request.uri = request.uri.slice(inside.length) || '/';
  if (fromDiscord || (request.cookies.dev_key && request.cookies.dev_key.value === key)) {
    request.headers['x-dev-door'] = { value: 'open' };
    return request;
  }
  if (request.querystring.key && request.querystring.key.value === key) {
    return {
      statusCode: 302,
      statusDescription: 'Found',
      headers: { location: { value: '/' }, 'cache-control': { value: 'no-store' } },
      cookies: { dev_key: { value: key, attributes: 'Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax' } },
    };
  }
  return request;
}
