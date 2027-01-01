import fs from 'node:fs';
import { expect, it } from 'vitest';

// The function in front of both sites, as Terraform fills it in (infra/modules/game/edge.tf)
const read = (path: string) => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const LOST = read('client/public/404.html');
const FILES = fs.readdirSync(new URL('../../client/public', import.meta.url), { withFileTypes: true }).filter((f) => f.isFile() && f.name !== '404.html');

function fillIn(settings: object): string {
  const values: Record<string, unknown> = {
    key: '', awake: true, closed: false, host: 'game.test', api_host: 'api.test',
    files: JSON.stringify(FILES.map((f) => f.name)), not_found: LOST, ...settings,
  };
  return read('infra/modules/game/gate.js').replace(/\$\{(\w+)\}/g, (_, name: string) => String(values[name]));
}

interface Asked { host?: string; html?: boolean; query?: string; cookies?: Record<string, string> }
function gate(settings: object = {}) {
  const code = fillIn(settings).replace(/^import .*$/m, '');
  const handler = new Function('cf', `${code}; return handler;`)({ updateRequestOrigin: () => {} });
  return (uri: string, { host = 'game.test', html = true, query = '', cookies = {} }: Asked = {}): string => {
    const values = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).map(([k, value]) => [k, { value }]));
    const answer = handler({
      viewer: { ip: '203.0.113.7' },
      request: {
        method: 'GET', uri, cookies: values(cookies), querystring: values(Object.fromEntries(new URLSearchParams(query))),
        headers: values({ host, ...(html && { accept: 'text/html' }) }), rawQueryString: () => query,
      },
    });
    if (!answer.statusCode) return answer.uri;
    return answer.body === LOST ? `${answer.statusCode} lost` : `${answer.statusCode} ${answer.headers.location?.value ?? ''}`.trim();
  };
}

it('fits into CloudFront', () => {
  expect(Buffer.byteLength(fillIn({ key: 'k'.repeat(40) }))).toBeLessThan(10_240);
});

it('opens the game, its files and the API, and nothing else', () => {
  const ask = gate();
  expect(ask('/')).toBe('/index.html');
  expect(ask('/', { query: 'table=ABC&signin=ok' })).toBe('/index.html');
  expect(ask('/any', { query: 'frame_id=1' })).toBe('/index.html');
  for (const { name } of FILES) expect(ask(`/${name}`)).toBe(`/${name}`);
  for (const same of ['/index.html', '/assets/a-1.js', '/api/me', '/api/admin/me', '/socket.io/']) expect(ask(same, { html: false })).toBe(same);
  expect(ask('/server/api/me', { html: false })).toBe('/api/me');
  for (const wrong of ['/nothing', '/a/b', '/admin.html', '/admin/', '/ADMIN', '/admin%2Ehtml', '/404.html', '/x.js']) {
    expect(ask(wrong), wrong).toBe('404 lost');
    expect(ask(wrong, { html: false }), wrong).toBe('404 lost');
  }
  // Whether that page exists, only the API may say
  expect(ask('/admin')).toBe('/api/admin/page');
});

it('has one address', () => {
  const ask = gate();
  expect(ask('/x', { host: 'www.game.test', query: 'a=1' })).toBe('301 https://game.test/x?a=1');
  for (const path of ['/', '/admin', '/api/me', '/server/api/health', '/socket.io/', '/assets/a.js']) {
    for (const html of [true, false]) expect(ask(path, { host: 'd1.cloudfront.net', html })).toBe('404 lost');
  }
  expect(gate({ host: '' })('/', { host: 'd1.cloudfront.net' })).toBe('/index.html');
});

it('sends strangers on dev to sign in, and back to where they were', () => {
  const ask = gate({ key: 'K' });
  expect(ask('/')).toBe('302 /api/door/start');
  expect(ask('/admin')).toBe('302 /api/door/start?to=%2Fadmin');
  expect(ask('/', { query: 'table=A' })).toBe('302 /api/door/start?to=%2F%3Ftable%3DA');
  const cookies = { '__Host-session': 'x' };
  expect(ask('/', { cookies })).toBe('/index.html');
  expect(ask('/nothing', { cookies })).toBe('404 lost');
  expect(ask('/activity-K/', { query: 'frame_id=1' })).toBe('/');
});

it('leads to the Discord page that adds the game', () => {
  const to = '302 https://discord.com/oauth2/authorize?client_id=42&scope=applications.commands';
  expect(gate({ discord_id: '42' })('/discord')).toBe(to);
  expect(gate({ discord_id: '42' })('/discord/')).toBe(to);
  expect(gate({ discord_id: '42' })('/discord', { html: false })).toBe(to);
  expect(gate({ discord_id: '' })('/discord')).toBe('404 lost');
});
