import { spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, SQSEvent } from 'aws-lambda';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BEATS, orderKey, type BeatItem, type Job, type LiveOrder, type OrderItem } from '../src/live/liveSide.js';

const SECRET = 'only-cloudfront-knows-this';
vi.hoisted(() => {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    SESSION_SECRET: 'x'.repeat(40),
    EDGE_SECRET: 'only-cloudfront-knows-this',
    PUBLIC_URL: 'https://game.test',
    DISCORD_ONLY: 'false',
    MAIL_FROM: 'hello@game.test',
    OWNER_LOGINS: 'discord:boss',
  });
});
const { createKammelhomServer } = await import('../src/app.js');
const { createWeb } = await import('../src/lambda/web.js');
const { createWorker } = await import('../src/lambda/jobs.js');
const { Sessions } = await import('../src/auth/sessions.js');
const { Leagues } = await import('../src/leagues/leagues.js');
const { Accounts } = await import('../src/store/accounts.js');
const { shareLimits } = await import('../src/net/rateLimit.js');
const { MemoryDb } = await import('../src/store/memoryDb.js');
const { newMember } = await import('./rankedHelpers.js');

let db: InstanceType<typeof MemoryDb>;
let orders: LiveOrder[];
let jobs: Job[];
/** What the game server answers to a question. */
let onOrder: ((o: LiveOrder) => unknown) | null;
let queueDown: boolean;

afterEach(() => void vi.useRealTimers());
beforeEach(() => {
  db = new MemoryDb();
  [orders, jobs, onOrder, queueDown] = [[], [], null, false];
});

const web = (only: 'players' | 'admin') =>
  createWeb(only, {
    db,
    giveUpMs: 600,
    orders: async (o) => {
      if (queueDown) throw new Error('no queue');
      orders.push(o);
      const answer = onOrder?.(o);
      if (answer !== undefined) await db.write({ put: { ...orderKey(o.id), answers: [answer], silent: 0 } as OrderItem });
    },
    jobs: async (j) => {
      if (queueDown) throw new Error('no queue');
      jobs.push(j);
    },
  });

interface Asked { body?: unknown; cookies?: string[]; headers?: Record<string, string>; query?: string }
function eventOf(method: string, path: string, { body, cookies, headers, query = '' }: Asked = {}): APIGatewayProxyEventV2 {
  const text = body === undefined ? undefined : JSON.stringify(body);
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: query,
    cookies,
    headers: {
      host: 'abc.execute-api.eu-north-1.amazonaws.com',
      'x-origin-secret': SECRET,
      'x-viewer-address': '203.0.113.7',
      'x-forwarded-for': '198.51.100.1, 10.0.0.1',
      ...(text && { 'content-type': 'application/json', 'content-length': String(text.length) }),
      ...(method !== 'GET' && { origin: 'https://game.test' }),
      ...headers,
    },
    requestContext: { http: { method, path, protocol: 'HTTP/1.1', sourceIp: '10.0.0.1', userAgent: 'x' } } as APIGatewayProxyEventV2['requestContext'],
    // The gateway sends some bodies like this
    body: text && Buffer.from(text).toString('base64'),
    isBase64Encoded: text !== undefined,
  };
}
const read = (r: APIGatewayProxyStructuredResultV2) => JSON.parse(r.body!);
const cookiesOf = (r: APIGatewayProxyStructuredResultV2) => (r.cookies ?? []).map((c) => c.split(';')[0]);

const beat = (at = Date.now(), id = 'one') =>
  db.write({ put: { pk: BEATS, sk: id, at, people: 3, tables: 2, waiting: { ranked: 1, quick: 0 } } as BeatItem });

async function owner(): Promise<string[]> {
  await newMember(db, 'boss');
  const token = await new Sessions(db, new Accounts(db, new Leagues(db))).start('boss', 'discord', undefined, undefined, { at: Date.now(), login: 'discord:boss' });
  return [`__Host-session=${token}`];
}

it('answers nobody who comes around CloudFront', async () => {
  const handler = web('players');
  for (const secret of ['', 'wrong', `${SECRET}x`]) {
    const res = await handler(eventOf('GET', '/api/health', { headers: { 'x-origin-secret': secret } }));
    expect(res.statusCode).toBe(403);
  }
  expect(read(await handler(eventOf('GET', '/api/health')))).toMatchObject({ ok: true });
  // Without an address nobody could be limited
  expect((await handler(eventOf('GET', '/api/health', { headers: { 'x-viewer-address': '' } }))).statusCode).toBe(503);
  // Every failure of our own has a code
  const broken = await handler({ ...eventOf('POST', '/api/session', { body: {} }), body: '{', isBase64Encoded: false });
  expect([broken.statusCode, read(broken)]).toEqual([400, { ok: false, code: 'INVALID' }]);
});

it('starts a guest, and signs in with a password and its cookies', async () => {
  const handler = web('players');
  const guest = await handler(eventOf('POST', '/api/session', { body: {} }));
  expect(guest).toMatchObject({ statusCode: 200, isBase64Encoded: false });
  expect(guest.headers).not.toHaveProperty('set-cookie');
  expect(guest.cookies![0]).toMatch(/^__Host-session=[\w-]{43}; Max-Age=\d+; Path=\/; .*HttpOnly; Secure; SameSite=Lax/);
  const guestCookies = cookiesOf(guest);
  expect(read(await handler(eventOf('GET', '/api/me', { cookies: ['other=1', ...guestCookies] })))).toMatchObject({ ok: true, guest: true });

  const login = { username: 'Abu_Fahd', password: 'a long enough one' };
  const start = await handler(eventOf('POST', '/api/auth/password/register', { cookies: guestCookies, body: { ...login, email: 'a@b.sa' } }));
  expect(read(start)).toEqual({ ok: true, sent: true });
  const mail = jobs[0] as Extract<Job, { kind: 'mail' }>;
  expect(mail.until).toBeGreaterThan(Date.now());
  const code = /\d{6}/.exec(mail.mail.text)![0];
  const made = await handler(eventOf('POST', '/api/auth/password/register', { cookies: guestCookies, body: { ...login, email: 'a@b.sa', code } }));
  expect(read(made)).toEqual({ ok: true });

  const wrong = await handler(eventOf('POST', '/api/auth/password/login', { body: { ...login, password: 'something else' } }));
  expect([wrong.statusCode, read(wrong).code]).toEqual([400, 'WRONG_PASSWORD']);
  const right = await handler(eventOf('POST', '/api/auth/password/login', { body: login }));
  const cookies = cookiesOf(right);
  expect(cookies.map((c) => c.split('=')[0]).sort()).toEqual(['__Host-known', '__Host-session']);
  expect(read(await handler(eventOf('GET', '/api/me', { cookies })))).toMatchObject({ guest: false, name: expect.any(String) });
  expect(orders.some((o) => o.order.what === 'changed')).toBe(true);
  // Another site may not use them
  const foreign = await handler(eventOf('POST', '/api/auth/logout', { cookies, headers: { origin: 'https://abc.execute-api.eu-north-1.amazonaws.com' } }));
  expect(foreign.statusCode).toBe(403);
});

it('says so when a code could not even be queued, but signing out works without a queue', async () => {
  const handler = web('players');
  const cookies = cookiesOf(await handler(eventOf('POST', '/api/session', { body: {} })));
  queueDown = true;
  const res = await handler(eventOf('POST', '/api/auth/email/start', { cookies, body: { email: 'a@b.sa' } }));
  expect([res.statusCode, read(res).code]).toEqual([503, 'UNAVAILABLE']);
  expect(read(await handler(eventOf('POST', '/api/auth/logout', { cookies, body: {} })))).toEqual({ ok: true });
});

it('keeps the admin routes on their own Lambda, also for the owner', async () => {
  const cookies = await owner();
  const [players, admin] = [web('players'), web('admin')];
  for (const path of ['/api/admin/me', '/api/ADMIN/me', '/api//admin/me', '/api/admin%2fme', '/api/x/../admin/me']) {
    expect((await players(eventOf('GET', path, { cookies }))).statusCode, path).toBe(404);
  }
  expect(read(await admin(eventOf('GET', '/api/admin/me', { cookies })))).toMatchObject({ ok: true, role: 'owner' });
  expect((await admin(eventOf('GET', '/api/me', { cookies }))).statusCode).toBe(404);
  expect((await admin(eventOf('POST', '/api/session', { body: {} }))).statusCode).toBe(404);
  expect(read(await admin(eventOf('GET', '/api/admin/overview')))).toEqual(read(await admin(eventOf('GET', '/api/admin2'))));
  // CloudFront brings requests for /admin here
  expect((await admin(eventOf('GET', '/api/admin/page'))).statusCode).toBe(404);
  expect((await admin(eventOf('GET', '/api/admin/page', { cookies }))).statusCode).toBe(200);
});

it('asks the live games through the queue, and does not wait for a server that is away', async () => {
  const cookies = await owner();
  await beat();
  onOrder = (o) => (o.order.what === 'ask' && o.order.question.what === 'games' ? [] : undefined);
  const admin = web('admin');
  expect(read(await admin(eventOf('GET', '/api/admin/games', { cookies })))).toEqual({ ok: true, games: [], silent: 0 });
  expect(orders[0].until).toBeGreaterThan(Date.now());
  expect(read(await admin(eventOf('GET', '/api/admin/overview', { cookies, query: 'days=3' })))).toMatchObject({ people: 3, tables: 2, offline: false });
  expect(read(await admin(eventOf('GET', '/api/admin/health', { cookies })))).not.toHaveProperty('sharedMs');
  // No answer
  onOrder = null;
  expect(read(await admin(eventOf('GET', '/api/admin/games', { cookies })))).toEqual({ ok: true, games: [], silent: 1 });

  await beat(Date.now() - 60_000);
  const later = web('admin');
  orders = [];
  expect(read(await later(eventOf('GET', '/api/admin/games', { cookies })))).toEqual({ ok: true, games: [], silent: 1 });
  expect(orders).toEqual([]);
  await newMember(db, 'ali');
  expect(read(await later(eventOf('POST', '/api/admin/players/ali', { cookies, body: { action: 'kick' } }))).code).toBe('UNAVAILABLE');
  expect(orders).toEqual([]); // never days later, at another table
  expect(read(await web('players')(eventOf('GET', '/api/live')))).toEqual({ ok: true, offline: true, people: 0, tables: 0 });
});

it('is careful when the game server does not answer in time', async () => {
  const cookies = await owner();
  await beat();
  await newMember(db, 'ali');
  const admin = web('admin');
  const post = async (path: string, body?: unknown) => read(await admin(eventOf('POST', `/api/admin${path}`, { cookies, body })));
  // Perhaps they play against each other
  expect((await post('/players/ali', { action: 'signOut' })).code).toBe('UNAVAILABLE');
  const game = { id: 'T1', kind: 'quick', private: false, phase: 'playing', people: [], computers: 4, score: [0, 0], startedAt: 1, lastMoveAt: 1, stuck: false };
  onOrder = (o) => (o.order.what === 'ask' && o.order.question.what === 'games' ? [game] : undefined);
  expect((await post('/games/T1/say', { text: 'hello' })).code).toBe('UNAVAILABLE');
  expect((await post('/games/T1/end', {})).code).toBe('UNAVAILABLE');
  const log = read(await admin(eventOf('GET', '/api/admin/log', { cookies })));
  expect(JSON.stringify(log)).toMatch(/endGame.*say|say.*endGame/);
  // With no server up nobody plays
  await beat(Date.now() - 60_000);
  const later = web('admin');
  expect(read(await later(eventOf('POST', '/api/admin/players/ali', { cookies, body: { action: 'signOut' } }))).ok).toBe(true);
});

it('changes the site, tells the servers, and packs a long answer', async () => {
  const cookies = await owner();
  const admin = web('admin');
  const site = { message: { ar: 'هلا', en: 'Hi' }, closed: ['ranked'], words: [] };
  expect(read(await admin(eventOf('PUT', '/api/admin/site', { cookies, body: site })))).toMatchObject({ ok: true });
  expect(orders.map((o) => o.order.what)).toEqual(['site']);
  const res = await admin(eventOf('GET', '/api/admin/past-games/none/replay', { cookies, headers: { 'accept-encoding': 'gzip' } }));
  expect(res).toMatchObject({ isBase64Encoded: true, headers: { 'content-encoding': 'gzip' } });
  expect(JSON.parse(gunzipSync(Buffer.from(res.body!, 'base64')).toString())).toMatchObject({ ok: true, replay: null });
  const head = await admin(eventOf('HEAD', '/api/admin/me', { cookies }));
  expect([head.statusCode, head.body]).toEqual([200, '']);
});

it('counts requests of one address on all copies together, and lets nobody in when it cannot count', async () => {
  // The limit counts in windows of 12 seconds: the test stays in the middle of one
  vi.useFakeTimers({ toFake: ['Date'], now: Math.floor(Date.now() / 12_000) * 12_000 + 1000 });
  const codes: number[] = [];
  for (let copy = 0; copy < 3; copy++) {
    const handler = web('players');
    for (let i = 0; i < 60; i++) codes.push((await handler(eventOf('GET', '/api/live', { headers: { 'x-forwarded-for': `10.1.1.${i}` } }))).statusCode!);
  }
  expect(codes.filter((c) => c === 200)).toHaveLength(120);
  expect((await web('players')(eventOf('GET', '/api/live', { headers: { 'x-viewer-address': '203.0.113.8' } }))).statusCode).toBe(200);

  const handler = web('players');
  vi.spyOn(db, 'write').mockRejectedValue(new Error('away'));
  const res = await handler(eventOf('POST', '/api/auth/password/login', { body: { username: 'someone', password: 'whatever it is' } }));
  expect(res.statusCode).toBe(503);
});

it('is also on the game server, at a second door with the same checks', async () => {
  shareLimits(null); // a game server counts for itself
  const server = createKammelhomServer({ db });
  await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  const post = async (path: string, origin: string) =>
    (await fetch(url + path, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{}' })).status;
  for (const door of ['/api', '/server/api']) {
    expect((await fetch(`${url}${door}/health`)).status).toBe(200);
    expect(await (await fetch(`${url}${door}/live`)).json()).toEqual({ ok: true, offline: false, people: 0, tables: 0 });
    expect(await post(`${door}/session`, 'https://elsewhere.test')).toBe(403);
    expect(await post(`${door}/session`, 'https://game.test')).toBe(200);
    expect((await fetch(`${url}${door}/admin/overview`)).status).toBe(404);
    expect((await fetch(`${url}${door}/nothing`, { headers: { accept: 'text/html' } })).status).toBe(404);
  }
  await server.close();
});

it('does the jobs, drops late mail, and gives back only what failed', async () => {
  const sent: string[] = [];
  const mailer = {
    send: async ({ to }: { to: string }) => {
      if (to === 'bad') throw new Error('refused');
      if (to === 'never') throw new Error('mail not sent: MessageRejected');
      sent.push(to);
    },
  };
  const worker = createWorker({ db, mailer, github: null });
  const mail = (to: string, until?: number): Job => ({ kind: 'mail', mail: { to, subject: 's', text: 't' }, until });
  const all = [mail('a'), mail('late', Date.now() - 1), mail('bad'), { kind: 'chores' }, { kind: 'reports' }, 'junk', mail('b', Date.now() + 5000), mail('never')];
  const Records = all.map((job, i) => ({ messageId: String(i), body: job === 'junk' ? '{' : JSON.stringify(job) }));
  expect(await worker({ Records } as unknown as SQSEvent)).toEqual({ batchItemFailures: [{ itemIdentifier: '2' }, { itemIdentifier: '5' }] });
  expect(sent).toEqual(['a', 'b']);
});

it('runs as the one packed file, and refuses to start without its secrets', () => {
  const cwd = new URL('..', import.meta.url);
  expect(spawnSync(process.execPath, ['build-lambda.mjs'], { cwd }).status).toBe(0);
  const code = `
    // Node would print the whole packed line of code with the error, more than fits here
    const { handler } = await import('./dist-lambda/players/index.mjs').catch((err) => (console.error(err.message), process.exit(1)));
    const event = ${JSON.stringify(eventOf('GET', '/api/config'))};
    const good = await handler(event);
    event.headers['x-origin-secret'] = 'wrong';
    console.log(good.statusCode, good.body, (await handler(event)).statusCode);`;
  const run = (env: Record<string, string>) =>
    spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd, encoding: 'utf8', env: { ...process.env, TABLE_NAME: 't', AWS_REGION: 'eu-north-1', ...env } });
  const { stdout, stderr } = run({ NODE_ENV: '' });
  expect(stdout, stderr).toMatch(/^200 \{.*"site":"real".*\} 403/);
  expect(run({ SESSION_SECRET: '' }).stderr).toContain('SESSION_SECRET must be set');
  expect(run({ EDGE_SECRET: 'unset' }).stderr).toContain('EDGE_SECRET must be set');
}, 30_000);
