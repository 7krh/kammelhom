import cf from 'cloudfront';

// What lies beside the game in client/public
var FILES = ${files};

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
  if (host && asked !== host && asked !== 'www.' + host) return notFound();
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
    return redirect('https://' + host + request.uri + (query ? '?' + query : ''), 301);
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
      var search = request.rawQueryString();
      var page = request.uri + (search ? '?' + search : '');
      return redirect('/api/door/start' + (page === '/' ? '' : '?to=' + encodeURIComponent(page)));
    }
    // CloudFront chose the game server by the address before the change, and it answers everything
    if (fromDiscord) return request;
  }
  // Our own short link for adding the game to Discord, also in server/src/app.ts
  if (/^\/discord\/?$/.test(request.uri) && '${discord_id}') return redirect('https://discord.com/oauth2/authorize?client_id=${discord_id}&scope=applications.commands');
  // Only the API knows who may see this page
  if (request.uri === '/admin') request.uri = '/api/admin/page';
  if (request.uri.indexOf('/api/') === 0) {
    cf.updateRequestOrigin({ hostHeader: '${api_host}' });
    return request;
  }
  if (request.uri.indexOf('/server/api/') === 0) {
    request.uri = request.uri.slice('/server'.length);
    return request;
  }
  if (request.uri.indexOf('/socket.io/') === 0) return request;

  // The rest are files in S3. The game is one page, and Discord opens it with frame_id
  if (request.uri === '/' || request.querystring.frame_id) request.uri = '/index.html';
  else if (request.uri !== '/index.html' && request.uri.indexOf('/assets/') !== 0 && FILES.indexOf(request.uri.slice(1)) === -1) return notFound();
  return request;
}

// client/public/404.html, also in server/src/admin/page.ts
function notFound() {
  return {
    statusCode: 404,
    statusDescription: 'Not Found',
    headers: {
      'content-type': { value: 'text/html; charset=utf-8' },
      'cache-control': { value: 'no-store' },
      'x-content-type-options': { value: 'nosniff' },
      'referrer-policy': { value: 'strict-origin-when-cross-origin' },
      'x-robots-tag': { value: 'noindex' },
    },
    body: `${not_found}`,
  };
}

function redirect(to, status) {
  return {
    statusCode: status || 302,
    statusDescription: status ? 'Moved Permanently' : 'Found',
    headers: { location: { value: to }, 'cache-control': { value: 'no-store' } },
  };
}
