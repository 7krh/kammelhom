import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Me, SignInMethod, SiteConfig } from '@kammelhom/engine';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryDb } from '../src/store/memoryDb.js';
import { clientPages } from './helpers.js';

const clientDistPath = clientPages();

// The real site and the dev site, each with its own settings and data. See docs/architecture/one-sign-in.md
const REAL = 'http://real.test';
const DEV = 'http://dev.test';
const COMMON = {
  SESSION_SECRET: 'test-only-'.repeat(4),
  DISCORD_CLIENT_ID: '111',
  DISCORD_CLIENT_SECRET: '',
  DISCORD_ONLY: 'false',
  DEVELOPERS_ONLY: '',
  OWNER_LOGINS: '',
  DEV_SITE_URL: '',
  REAL_SITE_URL: '',
};
const REAL_ENV = { PUBLIC_URL: REAL, DISCORD_CLIENT_SECRET: 'secret', OWNER_LOGINS: 'discord:42, discord:43', DEV_SITE_URL: `${DEV}/` };
const DEV_ENV = { PUBLIC_URL: DEV, DEVELOPERS_ONLY: 'true', REAL_SITE_URL: `${REAL}/` };

const HOUR = 3_600_000;
const realFetch = globalThis.fetch;
const cleanups: (() => unknown)[] = [];
const addresses = new Map<string, string>();
/** Requests from one of the servers to somewhere else. */
let asked: { url: string; init?: RequestInit }[];
let discordId: string;

/** Settings are read at import, so every site gets modules of its own. */
async function startSite(env: Partial<typeof COMMON> & { PUBLIC_URL: string }) {
  Object.assign(process.env, COMMON, env);
  vi.resetModules();
  const { createKammelhomServer } = await import('../src/app.js');
  const { config } = await import('../src/config.js');
  const { Accounts } = await import('../src/store/accounts.js');
  const { Leagues } = await import('../src/leagues/leagues.js');
  const { Sessions } = await import('../src/auth/sessions.js');
  const db = new MemoryDb();
  const accounts = new Accounts(db, new Leagues(db));
  const sessions = new Sessions(db, accounts);
  const server = createKammelhomServer({ db, clientDistPath });
  await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
  cleanups.push(() => server.close());
  const url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  addresses.set(env.PUBLIC_URL, url);
  return {
    url, db, config, accounts, sessions,
    sessionFor: async (method: SignInMethod, subject: string) =>
      sessions.start(await accounts.signIn({ method, subject, label: 'x', name: 'Saad' }), method),
    guest: async () => sessions.start(await accounts.createGuest()),
  };
}
type Site = Awaited<ReturnType<typeof startSite>>;
let real: Site;
let dev: Site;

beforeEach(async () => {
  asked = [];
  discordId = '42';
  vi.stubGlobal('fetch', async (to: string, init?: RequestInit) => {
    if (to.startsWith('http://127.0.0.1')) return realFetch(to, init);
    asked.push({ url: to, init });
    if (to === 'https://discord.com/api/oauth2/token') return Response.json({ access_token: 'at' });
    if (to === 'https://discord.com/api/users/@me') return Response.json({ id: discordId, username: 'saad', global_name: null, avatar: null });
    if (to.startsWith(REAL)) return realFetch(to.replace(REAL, addresses.get(REAL)!), init);
    throw new Error(`unexpected request to ${to}`);
  });
  real = await startSite(REAL_ENV);
  dev = await startSite(DEV_ENV);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const undo of cleanups.splice(0).reverse()) await undo();
});

const passTime = (ms: number) => {
  const now = Date.now() + ms;
  if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
};

/** Keeps the cookies of each site like a browser. */
class Browser {
  private jars = new Map<string, Map<string, string>>();

  jar(site: string) {
    if (!this.jars.has(site)) this.jars.set(site, new Map());
    return this.jars.get(site)!;
  }
  /** Opens one page, without following redirects. */
  async open(to: string) {
    const { origin, pathname, search } = new URL(to);
    const cookie = [...this.jar(origin)].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(addresses.get(origin)! + pathname + search, { redirect: 'manual', headers: { accept: 'text/html', cookie } });
    for (const line of res.headers.getSetCookie()) {
      expect(line).toContain('HttpOnly');
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (value) this.jar(origin).set(name, value);
      else this.jar(origin).delete(name);
    }
    const location = res.headers.get('location');
    return { status: res.status, text: await res.text(), next: location && new URL(location, to).href };
  }
  /** Follows redirects until a page opens, or one that starts with `stop` would. */
  async go(to: string, stop = '-') {
    for (let i = 0; i < 10; i++) {
      if (to.startsWith(stop)) return to;
      const { next } = await this.open(to);
      if (!next) return to;
      to = next;
    }
    throw new Error('redirects without end');
  }
  signedIn(site: string, session: string) {
    this.jar(site).set('session', session);
    return this;
  }
  get devSession() {
    return this.jar(DEV).get('session');
  }
}
const developer = async () => new Browser().signedIn(REAL, await real.sessionFor('discord', '42'));

const post = async (site: Site, path: string, body: object, session?: string, headers: Record<string, string> = {}) => {
  const res = await fetch(`${site.url}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(session && { authorization: `Bearer ${session}` }), ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, ...((await res.json()) as { ok: boolean; code?: string; session?: string; person?: object }) };
};
const get = (site: Site, path: string, session?: string, headers: Record<string, string> = {}) =>
  fetch(site.url + path, { redirect: 'manual', headers: { ...(session && { authorization: `Bearer ${session}` }), ...headers } });
const isOpen = async (session?: string) => (await get(dev, '/api/me', session)).status === 200;

const newVerifier = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};
async function newPass() {
  const { verifier, challenge } = newVerifier();
  const { code } = await post(real, '/dev/pass', { challenge }, await real.sessionFor('discord', '42'));
  return { code: code!, verifier };
}
const devSession = async () => (await post(dev, '/door/pass', await newPass())).session!;

async function connect(session?: string, extraHeaders = {}): Promise<Socket | null> {
  const socket = io(dev.url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { session }, extraHeaders });
  cleanups.push(() => socket.close());
  return new Promise((done) => socket.once('connect', () => done(socket)).once('connect_error', () => done(null)));
}

it('opens dev from the button in the game, and only for developers', async () => {
  expect(await (await developer()).go(`${REAL}/api/dev/enter`)).toBe(`${DEV}/`);
  const other = new Browser().signedIn(REAL, await real.sessionFor('discord', '7'));
  expect(await other.go(`${REAL}/api/dev/enter`)).toBe(`${REAL}/`);
  expect(other.devSession).toBeUndefined();
  expect(await new Browser().go(`${REAL}/api/dev/enter`)).toBe(`${REAL}/`);
});

describe('in a browser', () => {
  it('lets a developer who is signed in on the real site straight in', async () => {
    const browser = await developer();
    expect(await browser.go(`${DEV}/`)).toBe(`${DEV}/`);
    expect(await isOpen(browser.devSession)).toBe(true);
    expect([...browser.jar(DEV).keys()]).toEqual(['session']);
    const me = (await (await get(dev, '/api/me', browser.devSession)).json()) as Me;
    expect(me).toMatchObject({ name: 'Saad', guest: false, methods: [{ method: 'discord' }] });
    expect(me.canOpenDev).toBeUndefined();
    expect(asked.map((a) => a.url)).toEqual([`${REAL}/api/dev/token`]);
  });

  it('goes on after signing in on the real site', async () => {
    for (const session of [undefined, await real.guest()]) {
      const browser = new Browser();
      if (session) browser.signedIn(REAL, session);
      expect(await browser.go(`${DEV}/`)).toBe(`${REAL}/?signin=needed`);
      const there = new URL(await browser.go(`${REAL}/api/auth/discord/start`, 'https://discord.com'));
      const back = `${REAL}/api/auth/discord/callback?code=c&state=${there.searchParams.get('state')}`;
      expect((await browser.open(back)).next).toBe(`${REAL}/api/dev/enter`);
      expect(await browser.go(`${REAL}/api/dev/enter`)).toBe(`${DEV}/`);
      expect(await isOpen(browser.devSession)).toBe(true);
      // Only once
      expect((await browser.open(`${REAL}/api/dev/enter`)).next).toBe(`${DEV}/api/door/start`);
    }
  });

  it('sends everyone else to the real site', async () => {
    for (const session of [await real.sessionFor('discord', '7'), await real.sessionFor('google', '42')]) {
      const browser = new Browser().signedIn(REAL, session);
      expect(await browser.go(`${DEV}/`)).toBe(`${REAL}/`);
      expect(browser.devSession).toBeUndefined();
      expect(await post(real, '/dev/pass', { challenge: newVerifier().challenge }, session)).toMatchObject({ status: 403, code: 'NOT_ALLOWED' });
    }
    expect(await post(real, '/dev/pass', { challenge: newVerifier().challenge }, await real.guest())).toMatchObject({ status: 401 });
  });

  it('shows a page after a failure instead of going round in circles', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const browser = await developer();
    const callback = await browser.go(`${DEV}/`, `${DEV}/api/door/callback`);
    const forged = new URL(callback);
    forged.searchParams.set('state', newVerifier().verifier);
    const refused = async (to: string) => {
      const { status, text, next } = await browser.open(to);
      expect([status, next]).toEqual([403, null]);
      expect(text).toContain('/api/door/start');
    };
    for (const to of [forged.href, `${DEV}/api/door/callback`]) await refused(to);
    expect(asked).toEqual([]);
    expect((await browser.open(callback)).next).toBe(`${DEV}/`);
    await refused(callback); // that used up the cookie
    browser.jar(DEV).delete('session');

    const again = await browser.go(`${DEV}/`, `${DEV}/api/door/callback`);
    addresses.set(REAL, 'http://127.0.0.1:1'); // the real site is down
    expect(await browser.open(again)).toMatchObject({ status: 403, next: null });
    expect(browser.devSession).toBeUndefined();
  });

  it('comes back to the page that was asked for, in two tabs at once, and never to another site', async () => {
    const browser = await developer();
    const table = await browser.go(`${DEV}/?table=ABC`, `${DEV}/api/door/callback`);
    browser.jar(DEV).delete('session');
    expect(await browser.go(`${DEV}/`, `${DEV}/api/door/callback`)).toContain('callback');
    expect((await browser.open(table)).next).toBe(`${DEV}/?table=ABC`);
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', '/api/auth/logout', '/a\r\nb', 'x']) {
      const back = await browser.go(`${DEV}/api/door/start?to=${encodeURIComponent(bad)}`, `${DEV}/api/door/callback`);
      expect((await browser.open(back)).next, bad).toBe(`${DEV}/`);
    }
  });

  it('takes no address from the request', async () => {
    const browser = await developer();
    const state = newVerifier().verifier;
    const forged = 'redirect=https://evil.test&redirect_uri=https://evil.test&next=//evil.test';
    const { next } = await browser.open(`${REAL}/api/dev/enter?state=${state}&challenge=${newVerifier().challenge}&${forged}`);
    expect(next).toMatch(new RegExp(`^${DEV}/api/door/callback\\?code=[\\w-]{43}&state=${state}$`));
    for (const bad of ['state=x&challenge=y', `state=${state}`, `state=${state}&challenge=https://evil.test`, `state[]=${state}&challenge=${state}`]) {
      expect((await browser.open(`${REAL}/api/dev/enter?${bad}`)).next).toBe(`${DEV}/api/door/start`);
    }
    expect((await new Browser().open(`${DEV}/api/door/start?${forged}`)).next).toMatch(`${REAL}/api/dev/enter?state=`);
  });
});

describe('the admin page', () => {
  const STAFF = `${DEV}/api/door/start?staff=1&to=%2Fadmin%3Fsignin%3Ddone`;
  /** Signs in at Discord as whoever `discordId` is, and comes back. */
  async function signInAt(browser: Browser, from: string) {
    const there = new URL(await browser.go(from, 'https://discord.com'));
    return browser.go(`${REAL}/api/auth/discord/callback?code=c&state=${there.searchParams.get('state')}`);
  }
  const roleAt = async (site: Site, session?: string) =>
    ((await (await fetch(`${site.url}/api/admin/me`, { headers: { cookie: `session=${session}` } })).json()) as { role?: string }).role;

  it('opens after any sign-in with the login of the role', async () => {
    const browser = await developer();
    expect(await roleAt(real, browser.jar(REAL).get('session'))).toBeNull();
    expect(await signInAt(browser, `${REAL}/api/auth/discord/start?staff=1`)).toBe(`${REAL}/admin?signin=done`);
    expect(await roleAt(real, browser.jar(REAL).get('session'))).toBe('owner');
    const everyday = new Browser();
    expect(await signInAt(everyday, `${REAL}/api/auth/discord/start`)).toBe(`${REAL}/?signin=ok`);
    expect(await roleAt(real, everyday.jar(REAL).get('session'))).toBe('owner');
    // And dev opens its admin page without asking anything
    dev.config.ownerLogins.add('discord:42');
    expect(await everyday.go(`${DEV}/admin`)).toBe(`${DEV}/admin`);
    expect(await roleAt(dev, everyday.devSession)).toBe('owner');
    expect((await browser.open(`${REAL}/api/auth/discord/callback?code=c&state=x`)).next).toBe(`${REAL}/?signin=failed`);
  });

  it('lets staff into dev with the role they have on the real site', async () => {
    const plain = await developer();
    await plain.go(`${DEV}/`);
    expect(await roleAt(dev, plain.devSession)).toBeUndefined();

    const browser = await developer();
    dev.config.ownerLogins.add('discord:42');
    expect(await signInAt(browser, STAFF)).toBe(`${DEV}/admin?signin=done`);
    expect(await roleAt(dev, browser.devSession)).toBe('owner');

    discordId = '7';
    const id = await real.accounts.signIn({ method: 'discord', subject: '7', label: 'x', name: 'Talal' });
    await real.accounts.learnRole(id, { role: 'tester', login: 'discord:7' });
    const tester = new Browser();
    expect(await tester.go(`${DEV}/admin`)).toBe(`${REAL}/?signin=needed`);
    expect(await signInAt(tester, `${REAL}/api/auth/discord/start`)).toBe(`${DEV}/admin`);
    expect(await roleAt(dev, tester.devSession)).toBe('tester');
    // Taken away: dev closes, and coming back brings no role
    await real.accounts.learnRole(id, null);
    expect(await tester.go(`${DEV}/api/door/start`)).toBe(`${REAL}/`);
  });

  it('is closed to moderators on dev', async () => {
    discordId = '7';
    const id = await real.accounts.signIn({ method: 'discord', subject: '7', label: 'x', name: 'Majed' });
    await real.accounts.learnRole(id, { role: 'moderator', login: 'discord:7' });
    const browser = new Browser();
    await browser.go(`${DEV}/admin`);
    expect(await signInAt(browser, `${REAL}/api/auth/discord/start`)).toBe(`${REAL}/`);
  });

  it('lets a tester in who has Google and no Discord', async () => {
    const id = await real.accounts.signIn({ method: 'google', subject: '9', label: 'x', name: 'Talal' });
    await real.accounts.learnRole(id, { role: 'tester', login: 'google:9' });
    const tester = new Browser();
    tester.jar(REAL).set('session', await real.sessions.start(id, 'google'));
    expect(await tester.go(`${DEV}/`)).toBe(`${DEV}/`);
    expect(await roleAt(dev, tester.devSession)).toBeNull();
    // The admin page asks for the login of the role
    const google = `${REAL}/api/auth/google/start?staff=1`;
    expect(await tester.go(`${DEV}/admin`, google)).toBe(google);
    tester.jar(REAL).set('session', await real.sessions.start(id, 'google', undefined, undefined, { at: Date.now(), login: 'google:9' }));
    expect(await tester.go(STAFF)).toBe(`${DEV}/admin?signin=done`);
    expect(await roleAt(dev, tester.devSession)).toBe('tester');
  });
});

describe('in the Activity', () => {
  it('swaps a pass for a session', async () => {
    const origin = 'https://111.discordsays.com';
    const answer = await post(dev, '/door/pass', await newPass(), undefined, { origin });
    expect(answer).toMatchObject({ ok: true, name: 'Saad' });
    expect(await isOpen(answer.session)).toBe(true);
    expect(await connect(answer.session)).not.toBeNull();
    // How the Activity goes on after a reload
    expect(await post(dev, '/session', { client: 'activity', session: answer.session })).toMatchObject({ ok: true, session: answer.session });
    expect((await post(dev, '/door/pass', await newPass(), undefined, { origin: 'https://evil.test' })).status).toBe(403);
  });
});

describe('a pass', () => {
  it('is stored only as a hash', async () => {
    const { code } = await newPass();
    const hash = createHash('sha256').update(code).digest('hex');
    const { items } = await real.db.query(`PASS#${hash}`);
    expect(items).toHaveLength(1);
    expect(JSON.stringify(items)).not.toContain(code);
  });

  it('works once, and only with its verifier', async () => {
    const pass = await newPass();
    expect((await post(dev, '/door/pass', pass)).ok).toBe(true);
    expect(await post(dev, '/door/pass', pass)).toMatchObject({ status: 403, code: 'NOT_ALLOWED' });
    const { code } = await newPass();
    expect((await post(dev, '/door/pass', { code, verifier: newVerifier().verifier })).status).toBe(403);
    expect((await post(dev, '/door/pass', { code: { a: 1 }, verifier: null })).status).toBe(400);
  });

  it('lets only one of many requests at the same time win', async () => {
    const pass = await newPass();
    const answers = await Promise.all(Array.from({ length: 8 }, () => post(real, '/dev/token', pass)));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(answers.find((a) => a.ok)!.person).toEqual({ discordId: '42', name: 'Saad', role: 'owner' });
  });

  it('ends after 60 seconds, also when the database still has it', async () => {
    const pass = await newPass();
    passTime(59_000);
    expect((await post(real, '/dev/token', pass)).ok).toBe(true);
    const late = await newPass();
    const { items } = await real.db.query(`PASS#${createHash('sha256').update(late.code).digest('hex')}`);
    await real.db.write({ put: { ...items[0], ttl: undefined } });
    passTime(60_000);
    expect((await post(real, '/dev/token', late)).status).toBe(403);
  });

  it('is worth nothing once its owner is no developer or signed out everywhere', async () => {
    const first = await newPass();
    real.config.ownerLogins.delete('discord:42');
    expect((await post(dev, '/door/pass', first)).status).toBe(403);
    real.config.ownerLogins.add('discord:42');
    const second = await newPass();
    await real.accounts.signOutEverywhere(await real.accounts.signIn({ method: 'discord', subject: '42', label: 'x' }));
    expect((await post(dev, '/door/pass', second)).status).toBe(403);
  });
});

describe('the door of the dev site', () => {
  it('is closed for sessions without a pass, also of a developer', async () => {
    for (const session of [undefined, await dev.guest(), await dev.sessionFor('discord', '42')]) {
      for (const path of ['/api/me', '/API/me', '/api/ranked', '/api/auth/discord/start', '/api/dev/enter', '/api//me']) {
        expect((await get(dev, path, session)).status, path).toBe(403);
      }
      expect(await connect(session)).toBeNull();
      expect((await post(dev, '/session', { client: 'activity', session })).status).toBe(403);
    }
  });

  it('shows everybody the settings, the files and the pages inside Discord', async () => {
    expect((await get(dev, '/api/health')).status).toBe(200);
    expect(await (await get(dev, '/api/config')).json()).toEqual({
      discordClientId: '111', discordOnly: false, site: 'dev', realSite: REAL,
    } satisfies SiteConfig);
    // 200 or 404: whether the game is built does not matter here
    for (const path of ['/?frame_id=1&instance_id=2', '/assets/game.js']) {
      expect([200, 404]).toContain((await get(dev, path, undefined, { accept: 'text/html' })).status);
    }
    expect((await get(dev, '/table', undefined, { accept: 'text/html' })).headers.get('location')).toBe('/api/door/start?to=%2Ftable');
  });

  it('opens for whoever CloudFront opened it for', async () => {
    const headers = { 'x-dev-door': 'open' };
    expect((await get(dev, '/api/me', await dev.guest(), headers)).status).toBe(200);
    expect((await get(dev, '/', undefined, { ...headers, accept: 'text/html' })).headers.get('location')).toBeNull();
    expect(await connect(await dev.guest(), headers)).not.toBeNull();
  });

  it('closes 12 hours after the pass, also for a renewed session and new connections', async () => {
    const session = await devSession();
    const current = (await dev.sessions.verify(session))!;
    const renewed = (await dev.sessions.renew({ ...current, item: { ...current.item, createdAt: 0 } }))!;
    passTime(12 * HOUR - 60_000);
    expect(await isOpen(session)).toBe(true);
    expect(await isOpen(renewed)).toBe(true);
    passTime(2 * 60_000);
    expect(await isOpen(session)).toBe(false);
    expect(await isOpen(renewed)).toBe(false);
    expect(await connect(renewed)).toBeNull();
  });

  it('ends open connections when the 12 hours are over', async () => {
    const session = await devSession();
    const socket = (await connect(session))!;
    const ended = new Promise((done) => socket.once('session:ended', () => done(true)));
    const { user } = (await dev.sessions.verify(session))!;
    passTime(12 * HOUR);
    // Any change of the account checks its connections, like the timer does
    const headers = { 'x-dev-door': 'open' };
    const other = await dev.sessions.start(user.id, 'discord');
    await fetch(`${dev.url}/api/me`, {
      method: 'PATCH',
      headers: { ...headers, authorization: `Bearer ${other}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'New' }),
    });
    expect(await ended).toBe(true);
  });
});

describe('settings', () => {
  it('tells only developers on the real site that they may open dev', async () => {
    const me = async (session: string) => (await (await get(real, '/api/me', session)).json()) as Me;
    expect((await me(await real.sessionFor('discord', '43'))).canOpenDev).toBe(true);
    expect((await me(await real.sessionFor('discord', '7'))).canOpenDev).toBeUndefined();
    expect((await me(await real.guest())).canOpenDev).toBeUndefined();
    expect(await (await get(real, '/api/config')).json()).toEqual({ discordClientId: '111', discordOnly: false, site: 'real' });
  });

  it('keeps everybody out of a dev site that does not know the real one', async () => {
    dev = await startSite({ ...DEV_ENV, REAL_SITE_URL: 'unset', OWNER_LOGINS: 'discord:42', DEV_SITE_URL: DEV });
    const session = await dev.sessionFor('discord', '42');
    expect(await isOpen(session)).toBe(false);
    expect(await connect(session)).toBeNull();
    const browser = new Browser();
    expect(await browser.go(`${DEV}/`)).toBe(`${DEV}/api/door/start`);
    expect((await browser.open(`${DEV}/api/door/start`)).status).toBe(503);
    expect((await browser.open(`${DEV}/api/door/callback`)).status).toBe(403);
    expect((await post(dev, '/door/pass', newVerifier())).status).toBe(503);
    // A dev site gives no passes, whatever its settings say
    expect((await get(dev, '/api/dev/enter', undefined, { 'x-dev-door': 'open' })).status).toBe(404);
  });

  it('gives no passes on a real site without a dev site', async () => {
    {
      real = await startSite({ ...REAL_ENV, DEV_SITE_URL: '' });
      const session = await real.sessionFor('discord', '42');
      expect((await get(real, '/api/dev/enter', session)).status).toBe(404);
      for (const path of ['pass', 'token']) {
        const res = await fetch(`${real.url}/api/dev/${path}`, { method: 'POST', headers: { authorization: `Bearer ${session}` } });
        expect(res.status).toBe(404);
      }
      expect(((await (await get(real, '/api/me', session)).json()) as Me).canOpenDev).toBeUndefined();
    }
  });
});
