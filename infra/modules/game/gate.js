import cf from 'cloudfront';

// Runs on CloudFront before anything else. Developers enter dev with a pass from the real site (server/src/auth/developers.ts).
// The key opens the door without that, for the pipeline and for when the real site is down. Discord maps /dev to
// this address without it; <address>/activity-<key> still opens the door too. Only this function may set x-dev-door.
function handler(event) {
  var request = event.request;
  var key = '${key}';
  var awake = ${awake};
  var host = '${host}';
  // With a domain, the cloudfront.net address leads nowhere
  var asked = request.headers.host.value;
  if (host && asked !== host && asked !== 'www.' + host) {
    return {
      statusCode: 404,
      statusDescription: 'Not Found',
      headers: { 'content-type': { value: 'text/plain; charset=utf-8' }, 'cache-control': { value: 'no-store' } },
      body: 'Not found',
    };
  }
  var inside = '/activity-' + key;
  var fromDiscord = key && (request.uri === inside || request.uri.indexOf(inside + '/') === 0);
  if (${closed} || (!awake && fromDiscord)) {
    return {
      statusCode: 503,
      statusDescription: 'Asleep',
      headers: { 'content-type': { value: 'text/html; charset=utf-8' }, 'cache-control': { value: 'no-store' } },
      body: '<!doctype html><meta name="viewport" content="width=device-width"><title>Kammelhom</title><body style="display:grid;place-items:center;min-height:90vh;font:20px sans-serif;background:#dcc9a3;color:#3a2f27"><p>Kammelhom is asleep right now.</p>',
    };
  }
  // No game server. The words are those of API Gateway, so the game tries its other door (client/src/online/doors.ts)
  if (!awake && /^\/(server|socket\.io)\//.test(request.uri)) {
    return {
      statusCode: 503,
      statusDescription: 'Asleep',
      headers: { 'content-type': { value: 'application/json' }, 'cache-control': { value: 'no-store' } },
      body: '{"message":"Service Unavailable"}',
    };
  }
  delete request.headers['x-dev-door'];
  delete request.headers['x-origin-secret'];
  // API Gateway sees CloudFront as the visitor
  request.headers['x-viewer-address'] = { value: event.viewer.ip };
  // Pages opened at www move to the domain. Inside Discord (frame_id) they must stay in the frame
  var accept = request.headers.accept ? request.headers.accept.value : '';
  var isPage = request.method === 'GET' && accept.indexOf('text/html') !== -1 && !fromDiscord && !request.querystring.frame_id;
  if (host && asked !== host && isPage) {
    var query = request.rawQueryString();
    return redirect('https://' + host + request.uri + (query ? '?' + query : ''));
  }
  if (key) {
    if (fromDiscord) request.uri = request.uri.slice(inside.length) || '/';
    if (fromDiscord || (request.cookies.dev_key && request.cookies.dev_key.value === key)) {
      request.headers['x-dev-door'] = { value: 'open' };
    } else if (request.querystring.key && request.querystring.key.value === key) {
      var enter = redirect('/');
      enter.cookies = { dev_key: { value: key, attributes: 'Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax' } };
      return enter;
    } else if (isPage && !request.cookies['__Host-session'] && !/^\/(api|assets|server)\//i.test(request.uri)) {
      return redirect(request.uri === '/admin' ? '/api/door/start?to=admin' : '/api/door/start');
    }
    // CloudFront chose the game server by the address before the change, and it answers everything
    if (fromDiscord) return request;
  }
  if (request.uri.indexOf('/api/') === 0) {
    cf.updateRequestOrigin({ hostHeader: '${api_host}' });
    return request;
  }
  if (request.uri.indexOf('/server/api/') === 0) {
    request.uri = request.uri.slice('/server'.length);
    return request;
  }
  if (request.uri.indexOf('/socket.io/') === 0) return request;

  // The rest are files in S3. The admin page is only at /admin, where CloudFront adds its headers
  if (request.uri === '/admin') request.uri = '/admin.html';
  else if (/^\/admin(\.html|\/.*)?$/i.test(request.uri)) return redirect('/admin');
  // S3 understands odd spellings such as admin%2Ehtml, so they are no file here
  else if (request.uri.indexOf('%') !== -1 || !/\.[a-z0-9]+$/i.test(request.uri)) request.uri = '/index.html';
  return request;
}

function redirect(to) {
  return {
    statusCode: 302,
    statusDescription: 'Found',
    headers: { location: { value: to }, 'cache-control': { value: 'no-store' } },
  };
}
