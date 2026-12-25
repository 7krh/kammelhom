import { createHash, createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Me } from '@kammelhom/engine';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mail } from '../src/mail/mailer.js';
import { MemoryBus } from '../src/net/bus.js';
import type { Item } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { MemoryQueueStore } from '../src/store/queueStore.js';
import { MemoryTableStore } from '../src/store/tableStore.js';

const SECRET = 'test-only-'.repeat(4);
vi.hoisted(() => {
  Object.assign(process.env, {
    SESSION_SECRET: 'test-only-'.repeat(4),
    PUBLIC_URL: 'https://game.test/',
    DISCORD_CLIENT_ID: '111',
    DISCORD_CLIENT_SECRET: 'discord-secret',
    GOOGLE_CLIENT_ID: 'google-id',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    GITHUB_ISSUES_TOKEN: 'unset',
    DISCORD_ONLY: 'false',
  });
});
const { createKammelhomServer } = await import('../src/app.js');

const DAY = 86_400_000;
const realFetch = globalThis.fetch;
const cleanups: (() => unknown)[] = [];
let mails: Mail[];
let db: MemoryDb;
let url: string;
let startServer: (sendsMail?: boolean) => Promise<string>;
/** What Google puts into the next ID token. */
let claims: Record<string, unknown>;
let discordUser: Record<string, unknown>;
let asked: { url: string; body: URLSearchParams }[];

beforeEach(async () => {
  mails = [];
  asked = [];
  claims = {};
  discordUser = { id: '42', username: 'saad', global_name: 'سعد', avatar: null };
  db = new MemoryDb();
  const [tables, queue, bus] = [new MemoryTableStore(), new MemoryQueueStore(), new MemoryBus()];
  startServer = async (sendsMail = true) => {
    const mailer = sendsMail ? { send: async (mail: Mail) => void mails.push(mail) } : null;
    const server = createKammelhomServer({ db, mailer, shared: { tables, queue, bus: bus.connect() } });
    await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
    cleanups.push(() => server.close());
    return `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  };
  url = await startServer();
  vi.stubGlobal('fetch', async (to: string, init?: RequestInit) => {
    if (to.startsWith('http://127.0.0.1')) return realFetch(to, init);
    asked.push({ url: to, body: init?.body as URLSearchParams });
    if (to === 'https://discord.com/api/oauth2/token') return Response.json({ access_token: 'at' });
    if (to === 'https://discord.com/api/users/@me') return Response.json(discordUser);
    if (to === 'https://oauth2.googleapis.com/token') {
      const token = ['{}', JSON.stringify(claims), 'signature'].map((p) => Buffer.from(p).toString('base64url')).join('.');
      return Response.json({ id_token: token });
    }
    throw new Error(`unexpected request to ${to}`);
  });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const undo of cleanups.splice(0).reverse()) await undo();
});

/** Keeps cookies like a browser. */
class Browser {
  cookies = new Map<string, string>();
  constructor(private base = url) {}

  async open(method: string, path: string, body?: object, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.base}/api${path}`, {
      method,
      redirect: 'manual',
      headers: { cookie: this.cookie, origin: 'https://game.test', 'Content-Type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      expect(line).toMatch(/^__Host-.*Path=\/;.*HttpOnly; Secure; SameSite=Lax/);
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return res;
  }
  get cookie() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  get session() {
    return this.cookies.get('__Host-session');
  }
  async ask<T = { ok: boolean; code?: string }>(method: string, path: string, body?: object): Promise<T> {
    return (await (await this.open(method, path, body)).json()) as T;
  }
  me = () => this.ask<Me & { ok: boolean; code?: string }>('GET', '/me');

  /** Goes to Discord or Google and comes back. */
  async signIn(method: 'discord' | 'google', { link = false, state = '' } = {}): Promise<string> {
    asked = [];
    const start = await this.open('GET', `/auth/${method}/start${link ? '?link=1' : ''}`);
    const there = new URL(start.headers.get('location')!, 'https://game.test');
    if (there.searchParams.has('signin')) return there.searchParams.get('signin')!;
    const p = there.searchParams;
    expect(p.get('redirect_uri')).toBe(`https://game.test/api/auth/${method}/callback`);
    if (method === 'google') {
      claims = {
        iss: 'https://accounts.google.com', aud: 'google-id', sub: 'g1', name: 'Sara',
        exp: Date.now() / 1000 + 600, nonce: p.get('nonce'), ...claims,
      };
    }
    const back = await this.open('GET', `/auth/${method}/callback?code=c&state=${state || p.get('state')}`);
    if (asked.length > 0) {
      const verifier = asked.find((a) => a.body)!.body.get('code_verifier')!;
      expect(createHash('sha256').update(verifier).digest('base64url')).toBe(p.get('code_challenge'));
    }
    return new URL(back.headers.get('location')!, 'https://game.test').searchParams.get('signin')!;
  }
  async signInByMail(email: string, link?: boolean) {
    expect(await this.ask('POST', '/auth/email/start', { email, lang: 'ar' })).toEqual({ ok: true });
    return this.ask('POST', '/auth/email/verify', { email, code: codeIn(mails.at(-1)!), link });
  }
}
const codeIn = (mail: Mail) => /\d{6}/.exec(mail.text)![0];

async function guest(base?: string): Promise<Browser> {
  const browser = new Browser(base);
  expect(await browser.ask('POST', '/session', {})).toEqual({ ok: true }); // no token for scripts
  return browser;
}

async function connect(browser: Browser, base = url, origin = 'https://game.test'): Promise<Socket> {
  const socket = io(base, {
    transports: ['websocket'], forceNew: true, reconnection: false,
    extraHeaders: { cookie: browser.cookie, origin },
  });
  cleanups.push(() => socket.disconnect());
  await new Promise<void>((done, failed) => socket.once('connect', done).once('connect_error', failed));
  return socket;
}
const ended = (socket: Socket) => new Promise((done) => socket.once('session:ended', done));
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

describe('sessions', () => {
  it('keeps a guest in a cookie, and stores only a hash of it', async () => {
    const browser = await guest();
    const { id, guest: isGuest } = await browser.me();
    expect(isGuest).toBe(true);
    await browser.ask('POST', '/session', {});
    expect((await browser.me()).id).toBe(id);
    const stored = JSON.stringify([...(db as unknown as { items: Map<string, Item> }).items.values()]);
    expect(stored).toContain(id);
    expect(stored).not.toContain(browser.session);
    // Asking as the Activity does not hand out the token in the cookie
    const other = await browser.ask<{ session: string }>('POST', '/session', { client: 'activity' });
    expect(other.session).not.toBe(browser.session);
    const asOther = await browser.open('GET', '/me', undefined, { Authorization: `Bearer ${other.session}` });
    expect(((await asOther.json()) as Me).id).not.toBe(id);
  });

  it('refuses requests and connections that another site causes', async () => {
    const browser = await guest();
    for (const origin of ['https://evil.test', 'null', 'https://game.test.evil.test', 'https://222.discordsays.com']) {
      expect((await browser.open('PATCH', '/me', { name: 'x' }, { origin })).status).toBe(403);
      await expect(connect(browser, url, origin)).rejects.toThrow();
    }
    expect((await browser.open('PATCH', '/me', { name: 'x' }, { origin: 'https://111.discordsays.com' })).status).toBe(200);
    expect((await connect(browser)).connected).toBe(true);
  });

  it('replaces the token once a day and lets the old one work a minute longer', async () => {
    const browser = await guest();
    const { id } = await browser.me();
    const first = browser.cookie;
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + DAY + 1000 });
    await browser.ask('POST', '/session', {});
    expect(browser.cookie).not.toBe(first);
    const old = new Browser();
    old.cookies.set('__Host-session', first.split('=')[1]);
    vi.setSystemTime(Date.now() + 120_000);
    expect((await old.me()).id).toBe(id); // the new token never arrived anywhere yet
    expect((await browser.me()).id).toBe(id);
    await vi.waitFor(async () => {
      const items = [...(db as unknown as { items: Map<string, Item> }).items.values()];
      expect(items.some((i) => 'replaces' in i)).toBe(false);
    });
    expect((await old.me()).id).toBe(id);
    vi.setSystemTime(Date.now() + 61_000);
    expect((await old.me()).code).toBe('SIGN_IN_REQUIRED');
    expect((await browser.me()).id).toBe(id);
  });

  it('ends unused sessions: guests after 30 days, members after 14, or 30 in use', async () => {
    const [stranger, member] = [await guest(), await guest()];
    await member.signIn('discord');
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: start + 13 * DAY });
    await member.ask('POST', '/session', {});
    vi.setSystemTime(start + 26 * DAY);
    expect((await member.me()).ok).toBe(true);
    await member.ask('POST', '/session', {});
    expect((await stranger.me()).ok).toBe(true);
    vi.setSystemTime(start + 30 * DAY + 60_000);
    expect((await member.me()).code).toBe('SIGN_IN_REQUIRED');
    expect((await stranger.me()).code).toBe('SIGN_IN_REQUIRED');
  });

  it('swaps the signed token guests had before, but not once they became members', async () => {
    const sign = (payload: object, key = SECRET) => {
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;
    };
    const old = { id: 'guest-1', kind: 'guest', exp: Date.now() + DAY };
    const browser = new Browser();
    await browser.ask('POST', '/session', { session: sign(old) });
    expect((await browser.me()).id).toBe('guest-1');

    const bad = [sign(old, 'x'.repeat(32)), sign({ ...old, exp: 1 }), sign({ ...old, kind: 'discord' }), 'a.b', 7];
    for (const session of bad) {
      const other = new Browser();
      await other.ask('POST', '/session', { session });
      expect((await other.me()).id).not.toBe('guest-1');
    }
    await browser.signIn('discord');
    const late = new Browser();
    await late.ask('POST', '/session', { session: sign(old) });
    expect((await late.me()).id).not.toBe('guest-1');
  });

  it('signs out one browser, or everywhere at once, on every server', async () => {
    const [url2, one, two] = [await startServer(), await guest(), await guest()];
    await one.signIn('discord');
    await two.signIn('discord');
    const [s1, s2] = [await connect(one), await connect(two, url2)];

    const signedOut = ended(s1);
    await one.ask('POST', '/auth/logout');
    await signedOut;
    expect(one.session).toBeUndefined();
    expect(s2.connected).toBe(true);

    await one.ask('POST', '/session', {});
    await one.signIn('discord');
    const copy = one.cookie;
    const s3 = await connect(one);
    const over = Promise.all([ended(s2), ended(s3)]);
    await one.ask('POST', '/auth/logout-all');
    await over;
    expect((await two.me()).code).toBe('SIGN_IN_REQUIRED');
    one.cookies.set('__Host-session', copy.split('=')[1]);
    await expect(connect(one)).rejects.toThrow('unauthorized');
  });
});

describe('Discord and Google', () => {
  it('keep the guest as the new account, under a new session', async () => {
    const browser = await guest();
    const { id } = await browser.me();
    const before = browser.session!;
    expect(await browser.signIn('discord')).toBe('ok');
    expect(await browser.me()).toMatchObject({
      id, name: 'سعد', guest: false, methods: [{ method: 'discord', label: 'سعد' }], available: ['discord', 'google', 'email', 'password'],
    });
    const thief = new Browser();
    thief.cookies.set('__Host-session', before);
    expect((await thief.me()).ok).toBe(false);

    // The same person inside Discord gets the same account
    const { session } = await new Browser().ask<{ session: string }>('POST', '/token', { code: 'c' });
    const res = await new Browser().open('GET', '/me', undefined, { Authorization: `Bearer ${session}` });
    expect(((await res.json()) as Me).id).toBe(id);
  });

  it('refuse a wrong state, a reused answer and a token meant for someone else', async () => {
    quiet();
    const browser = await guest();
    expect(await browser.signIn('discord', { state: 'other' })).toBe('failed');
    const bad = [{ nonce: 'x' }, { aud: 'x' }, { iss: 'https://evil.test' }, { exp: 1 }, { sub: '' }];
    for (const wrong of bad) {
      claims = wrong;
      expect(await browser.signIn('google')).toBe('failed');
    }
    expect((await browser.me()).guest).toBe(true);
    claims = {};
    expect(await browser.signIn('google')).toBe('ok');
    const again = await browser.open('GET', '/auth/google/callback?code=c&state=x');
    expect(again.headers.get('location')).toBe('/?signin=failed');
  });

  it('are added to an account and removed again, and never taken from a used one', async () => {
    const browser = await guest();
    await browser.signIn('discord');
    const { id } = await browser.me();
    expect(await browser.signIn('google', { link: true })).toBe('linked');
    expect((await browser.me()).methods.map((m) => m.method)).toEqual(['discord', 'google']);

    const other = await guest();
    discordUser = { ...discordUser, id: '43' };
    await other.signIn('discord');
    await db.write({ put: { pk: `USER#${id}`, sk: 'RATING#0001' } });
    claims = {};
    expect(await other.signIn('google', { link: true })).toBe('USED_BY_OTHER');
    expect((await other.me()).methods.map((m) => m.method)).toEqual(['discord']);

    expect(await browser.ask('POST', '/auth/unlink', { method: 'google' })).toEqual({ ok: true });
    expect(await browser.ask('POST', '/auth/unlink', { method: 'google' })).toMatchObject({ code: 'NOT_FOUND' });
    expect(await browser.ask('POST', '/auth/unlink', { method: 'discord' })).toMatchObject({ code: 'LAST_METHOD' });
    claims = {};
    expect(await other.signIn('google', { link: true })).toBe('linked');
  });

  it('add a method only to the account that asked for it', async () => {
    const browser = await guest();
    await browser.signIn('discord');
    const start = await browser.open('GET', '/auth/google/start?link=1');
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    await browser.ask('POST', '/auth/logout');
    await browser.ask('POST', '/session', {});
    const back = await browser.open('GET', `/auth/google/callback?code=c&state=${state}`);
    expect(back.headers.get('location')).toBe('/?signin=failed');
  });
});

describe('email codes', () => {
  it('sign in, once, and only in the browser that asked', async () => {
    const [browser, thief] = [await guest(), await guest()];
    const { id } = await browser.me();
    await browser.ask('POST', '/auth/email/start', { email: ' Saad@Mail.test ', lang: 'en' });
    expect(mails[0]).toMatchObject({ to: 'saad@mail.test', subject: 'Your Kammelhom code' });
    const answer = { email: 'saad@mail.test', code: codeIn(mails[0]) };
    expect(await thief.ask('POST', '/auth/email/verify', answer)).toMatchObject({ code: 'WRONG_CODE' });
    expect(await browser.ask('POST', '/auth/email/verify', { ...answer, email: 'other@mail.test' })).toMatchObject({ code: 'WRONG_CODE' });
    expect(await browser.ask('POST', '/auth/email/verify', answer)).toEqual({ ok: true });
    expect(await browser.me()).toMatchObject({ id, guest: false, methods: [{ method: 'email', label: 'saad@mail.test' }] });
    expect(await browser.ask('POST', '/auth/email/verify', answer)).toMatchObject({ code: 'WRONG_CODE' });
    expect((await browser.me()).name).not.toContain('saad');
  });

  it('allow five tries, also when they come all at once, and ten minutes', async () => {
    const browser = await guest();
    const email = 'a@b.test';
    const verify = (code: string) => browser.ask('POST', '/auth/email/verify', { email, code });
    await browser.ask('POST', '/auth/email/start', { email });
    const code = codeIn(mails[0]);
    const wrong = code === '000000' ? '000001' : '000000';
    await Promise.all(Array.from({ length: 5 }, () => verify(wrong)));
    expect(await verify(code)).toMatchObject({ code: 'WRONG_CODE' });

    await browser.ask('POST', '/auth/email/start', { email });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60_000 });
    expect(await verify(codeIn(mails[1]))).toMatchObject({ code: 'WRONG_CODE' });
  });

  it('are limited per address, with the same answers whether the account exists or not', async () => {
    const browser = await guest();
    await browser.signInByMail('known@b.test');
    const other = await guest();
    const answers = async (email: string, times: number) => {
      const codes: unknown[] = [];
      for (let i = 0; i < times; i++) codes.push((await other.ask('POST', '/auth/email/start', { email })).code);
      return codes;
    };
    expect(await answers('new@b.test', 6)).toEqual([...Array(5).fill(undefined), 'LIMIT']);
    expect(await answers('known@b.test', 5)).toEqual([...Array(4).fill(undefined), 'LIMIT']);
    expect(await other.ask('POST', '/auth/email/start', { email: 'x@y' })).toMatchObject({ code: 'INVALID' });
  });

  it('can be added in the Activity, and an existing mail address hears about new methods', async () => {
    const { session } = await new Browser().ask<{ session: string }>('POST', '/token', { code: 'c' });
    const bearer = { Authorization: `Bearer ${session}` };
    const activity = async (path: string, body: object) =>
      (await (await new Browser().open('POST', path, body, bearer)).json()) as unknown;
    await activity('/auth/email/start', { email: 'a@b.test' });
    expect(await activity('/auth/email/verify', { email: 'a@b.test', code: codeIn(mails[0]), link: true })).toEqual({ ok: true });

    const browser = await guest();
    await browser.signIn('discord');
    mails = [];
    await browser.signIn('google', { link: true });
    expect(mails).toMatchObject([{ to: 'a@b.test' }]);
    expect(mails[0].html).toContain('dir="rtl"');
    expect(mails[0].text).toContain('Google');
  });
});

// Hashing passwords is slow on purpose, and slower still on a busy machine
describe('username and password, without mail', { timeout: 30_000 }, () => {
  beforeEach(async () => void (url = await startServer(false)));
  const PASSWORD = 'سر طويل 77';
  type Done = { ok: boolean; code?: string; recoveryCode: string; retryAt?: number };
  const register = (browser: Browser, username: string, more: object = {}) =>
    browser.ask<Done>('POST', '/auth/password/register', { username, password: PASSWORD, ...more });
  const login = (browser: Browser, username: string, password: unknown = PASSWORD) =>
    browser.ask<Done>('POST', '/auth/password/login', { username, password });
  const reset = (browser: Browser, username: string, recoveryCode: string, password = 'another one 5') =>
    browser.ask<Done>('POST', '/auth/password/reset', { username, recoveryCode, password });
  const stored = () => JSON.stringify([...(db as unknown as { items: Map<string, Item> }).items.values()]);

  it('keep the guest as the new account, and sign in anywhere, also in capital letters', async () => {
    const browser = await guest();
    const { id, name } = await browser.me();
    const before = browser.session;
    const { ok, recoveryCode } = await register(browser, 'Abu.Fahd_1');
    expect(ok).toBe(true);
    expect(recoveryCode).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(await browser.me()).toMatchObject({
      id, name, guest: false, methods: [{ method: 'password', label: 'Abu.Fahd_1' }],
    });
    expect(browser.session).not.toBe(before);
    for (const secret of [PASSWORD, recoveryCode, recoveryCode.replaceAll('-', '')]) expect(stored()).not.toContain(secret);
    const file = JSON.stringify(await browser.ask('GET', '/me/export'));
    expect(file).toContain('Abu.Fahd_1');
    expect(file).not.toMatch(/scrypt|recovery/);

    const other = await guest();
    expect(await login(other, ' ABU.fahd_1 ')).toEqual({ ok: true });
    expect((await other.me()).id).toBe(id);
    expect(await register(await guest(), 'abu.FAHD_1')).toMatchObject({ code: 'NAME_TAKEN' });
  });

  it('give a name to one of two players who take it at once, and never the other one the account', async () => {
    const [a, b] = [await guest(), await guest()];
    const ids = [(await a.me()).id, (await b.me()).id];
    const answers = await Promise.all([register(a, 'saad'), register(b, 'SAAD')]);
    expect(answers.map((r) => r.code ?? 'ok').sort()).toEqual(['NAME_TAKEN', 'ok']);
    expect([(await a.me()).id, (await b.me()).id]).toEqual(ids);
  });

  it('refuse bad names and passwords', async () => {
    const browser = await guest();
    for (const name of ['ab', 'a'.repeat(21), 'sa ad', 'sa-ad', 'سعد', 'sааd', '', 7]) {
      expect(await register(browser, name as string)).toMatchObject({ code: 'INVALID' });
    }
    const bad = ['short 7', 'x7'.repeat(65), 'Password123', '12345678', '98765432', '12341234', 'zzzzzzzzz', 'SAAD.2030', null];
    for (const password of bad) expect(await register(browser, 'saad.2030', { password })).toMatchObject({ code: 'INVALID' });
    expect((await browser.me()).guest).toBe(true);
  });

  it('answer the same for a wrong password and an unknown name, also when there were too many tries', async () => {
    await register(await guest(), 'known');
    const answers = async (name: string) => {
      const other = await guest();
      const codes: unknown[] = [];
      for (let i = 0; i < 11; i++) codes.push((await login(other, name, 'wrong one')).code);
      return codes;
    };
    const expected = [...Array(10).fill('WRONG_PASSWORD'), 'LIMIT'];
    expect(await answers('known')).toEqual(expected);
    expect(await answers('nobody')).toEqual(expected);
    const other = await guest();
    const [wrong, unknown] = [await reset(other, 'known', 'AAAA'), await reset(other, 'nobody', 'AAAA')];
    expect(wrong).toEqual({ ok: false, code: 'WRONG_CODE' });
    expect(unknown).toEqual(wrong);
  });

  it('stop guessing from strangers, but not the player, and only for a quarter of an hour', async () => {
    const [owner, stranger, newPhone] = [await guest(), await guest(), await guest()];
    const { recoveryCode } = await register(owner, 'saad');
    await Promise.all(Array.from({ length: 5 }, () => login(stranger, 'saad', 'wrong one')));
    await Promise.all(Array.from({ length: 5 }, () => login(stranger, 'saad', 'wrong one')));
    expect(await login(newPhone, 'saad')).toMatchObject({ code: 'LIMIT' });
    await owner.ask('POST', '/auth/logout');
    expect(await login(owner, 'saad')).toEqual({ ok: true });
    // The mark of one name helps with no other
    stranger.cookies.set('__Host-known', owner.cookies.get('__Host-known')!);
    await register(await guest(), 'other');
    for (let i = 0; i < 10; i++) await login(stranger, 'other', 'wrong one');
    expect(await login(stranger, 'other')).toMatchObject({ code: 'LIMIT' });

    expect(await reset(newPhone, 'saad', recoveryCode)).toMatchObject({ ok: true });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 15 * 60_000 + 1000 });
    expect(await login(await guest(), 'saad', 'another one 5')).toEqual({ ok: true });
  });

  it('limit new accounts from one address, but not for a taken name', async () => {
    const browser = await guest();
    await register(browser, 'name0');
    for (let i = 0; i < 12; i++) expect(await register(browser, 'name0')).toMatchObject({ code: 'NAME_TAKEN' });
    const codes: unknown[] = [];
    for (let i = 1; i < 11; i++) codes.push((await register(await guest(), `name${i}`)).code);
    expect(codes).toEqual([...Array(9).fill(undefined), 'LIMIT']);
  });

  it('let the recovery code set a new password once, and end every other session', async () => {
    const [browser, lost] = [await guest(), await guest()];
    const { recoveryCode } = await register(browser, 'saad');
    const { id } = await browser.me();
    const over = ended(await connect(browser));
    expect(await reset(lost, 'saad', recoveryCode, '12345678')).toMatchObject({ code: 'INVALID' });
    // Typed by hand: small letters, no lines, O for zero
    const typed = recoveryCode.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l');
    const done = await reset(lost, 'Saad', typed);
    expect(done.ok).toBe(true);
    expect(done.recoveryCode).not.toBe(recoveryCode);
    await over;
    expect((await browser.me()).code).toBe('SIGN_IN_REQUIRED');
    expect((await lost.me()).id).toBe(id);
    expect(await reset(await guest(), 'saad', recoveryCode)).toMatchObject({ code: 'WRONG_CODE' });
    const other = await guest();
    expect(await login(other, 'saad')).toMatchObject({ code: 'WRONG_PASSWORD' });
    expect(await login(other, 'saad', 'another one 5')).toEqual({ ok: true });
  });

  it('change with the old password, and only this browser stays in', async () => {
    const [browser, other] = [await guest(), await guest()];
    await register(browser, 'saad');
    await login(other, 'saad');
    const [mine, theirs] = [await connect(browser), await connect(other)];
    const change = (password: string, newPassword: string, as = browser) =>
      as.ask('POST', '/auth/password/change', { password, newPassword });
    expect(await change('wrong one', 'another one 5')).toMatchObject({ code: 'WRONG_PASSWORD' });
    expect(await change(PASSWORD, 'saad')).toMatchObject({ code: 'INVALID' });
    const [over, before] = [ended(theirs), browser.session];
    expect(await change(PASSWORD, 'another one 5')).toEqual({ ok: true });
    await over;
    expect(browser.session).not.toBe(before);
    expect((await browser.me()).ok).toBe(true);
    expect((await other.me()).code).toBe('SIGN_IN_REQUIRED');
    expect(mine.connected).toBe(true);
    expect(await change(PASSWORD, 'another one 5', await guest())).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('can be added to a Discord account and removed, also in the Activity', async () => {
    const { session } = await new Browser().ask<{ session: string }>('POST', '/token', { code: 'c' });
    const activity = async (path: string, body?: object) =>
      (await (await new Browser().open(body ? 'POST' : 'GET', path, body, { Authorization: `Bearer ${session}` })).json()) as Me & Done;
    const account = { username: 'saad', password: PASSWORD };
    expect(await activity('/auth/password/register', account)).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(await activity('/auth/password/login', account)).toMatchObject({ code: 'NOT_ALLOWED' });
    expect((await activity('/auth/password/register', { ...account, link: true })).recoveryCode).toHaveLength(19);
    expect(await activity('/auth/password/register', { ...account, username: 'two', link: true })).toMatchObject({ code: 'INVALID' });

    const browser = await guest();
    await login(browser, 'saad');
    const { id } = await activity('/me');
    expect((await browser.me()).id).toBe(id);
    expect(await activity('/auth/password/change', { password: PASSWORD, newPassword: 'another one 5' })).toEqual({ ok: true });
    expect((await activity('/me')).id).toBe(id);
    expect((await browser.me()).ok).toBe(false);

    expect(await activity('/auth/unlink', { method: 'password' })).toEqual({ ok: true });
    expect(stored()).not.toContain('scrypt');
    expect(await activity('/auth/unlink', { method: 'discord' })).toMatchObject({ code: 'LAST_METHOD' });
  });

  it('take a Discord name and picture when Discord is added later', async () => {
    const browser = await guest();
    await register(browser, 'saad');
    discordUser = { ...discordUser, avatar: 'abc' };
    expect(await browser.signIn('discord', { link: true })).toBe('linked');
    expect((await browser.me()).avatarUrl).toContain('abc');
  });
});

describe('username and password with an email', { timeout: 30_000 }, () => {
  const account = { username: 'saad', password: 'سر طويل 77', email: 'Saad@b.test' };
  const register = (browser: Browser, more: object = {}) => browser.ask('POST', '/auth/password/register', { ...account, ...more });
  const reset = (browser: Browser, more: object = {}) =>
    browser.ask('POST', '/auth/password/reset-by-email', { email: 'saad@b.test', password: 'another one 5', ...more });
  const made = async (more: object = {}) => {
    const browser = await guest();
    expect(await register(browser, more)).toEqual({ ok: true, sent: true });
    expect(await register(browser, { ...more, code: codeIn(mails.at(-1)!) })).toEqual({ ok: true });
    return browser;
  };

  it('makes the account only once the code is right, and gives nothing to save', async () => {
    const browser = await guest();
    const { id } = await browser.me();
    expect(await register(browser, { email: 'x@y' })).toMatchObject({ code: 'INVALID_EMAIL' });
    expect(await register(browser, { email: undefined })).toMatchObject({ code: 'INVALID_EMAIL' });
    expect(await register(browser, { lang: 'en' })).toEqual({ ok: true, sent: true });
    expect(mails).toMatchObject([{ to: 'saad@b.test', subject: 'Your Kammelhom code' }]);
    const code = codeIn(mails[0]);
    expect(await register(browser, { code: code === '000000' ? '000001' : '000000' })).toMatchObject({ code: 'WRONG_CODE' });
    expect(await register(browser, { code, email: 'other@b.test' })).toMatchObject({ code: 'WRONG_CODE' });
    expect((await browser.me()).guest).toBe(true);
    expect(await register(browser, { code })).toEqual({ ok: true });
    expect(await browser.me()).toMatchObject({
      id, guest: false, methods: [{ method: 'password', label: 'saad' }, { method: 'email', label: 'saad@b.test' }],
    });
    expect(await (await guest()).ask('POST', '/auth/password/login', account)).toEqual({ ok: true });
  });

  it('never opens or changes the account that has the email, and says so only to its owner', async () => {
    await made();
    const other = await guest();
    expect(await register(other, { username: 'two' })).toEqual({ ok: true, sent: true });
    expect(await register(other, { username: 'two', code: codeIn(mails.at(-1)!) })).toMatchObject({ code: 'EMAIL_TAKEN' });
    expect((await other.me()).guest).toBe(true);
    expect(await register(await guest(), { email: 'new@b.test' })).toMatchObject({ code: 'NAME_TAKEN' });
  });

  it('sets a new password with a code from the email, and ends every other session', async () => {
    const [browser, lost] = [await made(), await guest()];
    const { id } = await browser.me();
    expect(await reset(lost, { password: '12345678' })).toMatchObject({ code: 'INVALID' });
    expect(await reset(lost)).toEqual({ ok: true, sent: true });
    const code = codeIn(mails.at(-1)!);
    expect(await reset(await guest(), { code })).toMatchObject({ code: 'WRONG_CODE' }); // another browser
    expect(await reset(lost, { code })).toEqual({ ok: true });
    expect((await lost.me()).id).toBe(id);
    expect((await browser.me()).code).toBe('SIGN_IN_REQUIRED');
    const login = (password: string) => lost.ask('POST', '/auth/password/login', { username: 'saad', password });
    expect(await login(account.password)).toMatchObject({ code: 'WRONG_PASSWORD' });
    // There is no recovery code that could open it
    expect(await lost.ask('POST', '/auth/password/reset', { username: 'saad', recoveryCode: '', password: 'a third one 6' })).toMatchObject({ code: 'WRONG_CODE' });
    const nobody = await guest();
    await reset(nobody, { email: 'nobody@b.test' });
    expect(await reset(nobody, { email: 'nobody@b.test', code: codeIn(mails.at(-1)!) })).toMatchObject({ code: 'NO_USERNAME' });
  });

  it('keeps the email while the password has no other way back', async () => {
    const browser = await made();
    const unlink = () => browser.ask('POST', '/auth/unlink', { method: 'email' });
    expect(await unlink()).toMatchObject({ code: 'LAST_METHOD' });
    await browser.signIn('discord', { link: true });
    expect(await unlink()).toEqual({ ok: true });
  });

  it('never leaves an account with only an email, which signs nobody in', async () => {
    const browser = await guest();
    await browser.signIn('discord');
    await browser.signInByMail('mine@b.test', true);
    expect(await browser.ask('POST', '/auth/unlink', { method: 'discord' })).toMatchObject({ code: 'LAST_METHOD' });
    await browser.signIn('google', { link: true });
    mails = [];
    expect(await browser.ask('POST', '/auth/unlink', { method: 'google' })).toEqual({ ok: true });
    expect(mails).toMatchObject([{ to: 'mine@b.test', subject: expect.stringContaining('was removed') }]);
  });

  it('can be another email later, soon after a sign-in, and the old one hears about it', async () => {
    const [browser, other] = [await made(), await made({ username: 'two', email: 'two@b.test' })];
    const start = (email: string) => browser.ask('POST', '/auth/email/start', { email, change: true });
    const verify = (email: string) => browser.ask('POST', '/auth/email/verify', { email, code: codeIn(mails.at(-1)!), change: true });
    await start('two@b.test');
    expect(await verify('two@b.test')).toMatchObject({ code: 'USED_BY_OTHER' });
    await start('new@b.test');
    expect(await verify('new@b.test')).toEqual({ ok: true });
    expect(mails.at(-1)).toMatchObject({ to: 'saad@b.test', subject: expect.stringContaining('email of your account') });
    expect((await browser.me()).methods.map((m) => m.label)).toEqual(['saad', 'new@b.test']);
    // The old address opens nothing any more, and is free for somebody else
    const lost = await guest();
    await reset(lost);
    expect(await reset(lost, { code: codeIn(mails.at(-1)!) })).toMatchObject({ code: 'NO_USERNAME' });
    expect((await other.me()).methods).toHaveLength(2);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 16 * 60_000 });
    expect(await start('third@b.test')).toMatchObject({ code: 'FRESH_SIGN_IN' });
    expect(await browser.ask('POST', '/auth/email/verify', { email: 'third@b.test', code: '000000', change: true })).toMatchObject({ code: 'FRESH_SIGN_IN' });
  });

  it('counts name+anything as the same mailbox', async () => {
    const browser = await guest();
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await browser.ask('POST', '/auth/email/start', { email: `a+${i}@b.test` })).code);
    expect(codes).toEqual([...Array(5).fill(undefined), 'LIMIT']);
  });

  it('is added to a Discord account, without asking again for an email it has', async () => {
    const browser = await guest();
    await browser.signIn('discord');
    expect(await register(browser, { link: true })).toEqual({ ok: true, sent: true });
    await browser.signInByMail('mine@b.test', true);
    expect(await register(browser, { link: true, email: undefined })).toEqual({ ok: true });
    expect((await browser.me()).methods).toHaveLength(3);
  });
});

describe('the own account', () => {
  it('can be renamed, and open connections notice', async () => {
    const browser = await guest();
    const socket = await connect(browser);
    expect(await browser.ask('PATCH', '/me', { name: ' \u202Eأبو فهد ' })).toEqual({ ok: true });
    expect(await browser.ask('PATCH', '/me', { name: '  ' })).toMatchObject({ code: 'INVALID' });
    await socket.emitWithAck('account:sync', { displayName: 'اسم من اللعبة' });
    expect((await browser.me()).name).toBe('أبو فهد');
    const { roomId } = (await socket.emitWithAck('room:join', { playerName: 'x', settings: {} })) as { roomId: string };
    const list = (await socket.emitWithAck('rooms:list')) as { roomId: string; hostName: string }[];
    expect(list.find((r) => r.roomId === roomId)!.hostName).toBe('أبو فهد');
  });

  it('can be downloaded', async () => {
    const browser = await guest();
    await browser.signInByMail('a@b.test');
    const file = await browser.ask<Record<string, unknown>>('GET', '/me/export');
    expect(file).toMatchObject({ ok: true, account: [{ methods: [{ subject: 'a@b.test' }] }], seasons: [] });
    expect(JSON.stringify(file)).not.toMatch(/SESSION#|USER#/);
  });

  it('can be deleted after a fresh sign-in, and brought back within a week', async () => {
    const browser = await guest();
    await browser.signIn('discord');
    const { id } = await browser.me();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 16 * 60_000 });
    expect(await browser.ask('DELETE', '/me')).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
    await browser.signIn('discord');
    const socket = await connect(browser);
    const over = ended(socket);
    const copy = browser.cookie;
    expect(await browser.ask('DELETE', '/me')).toEqual({ ok: true });
    await over;
    browser.cookies.set('__Host-session', copy.split('=')[1]);
    expect(await browser.me()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
    vi.setSystemTime(Date.now() + 1000);
    await browser.signIn('discord');
    expect((await browser.me()).id).toBe(id);

    const stranger = await guest();
    const { id: gone } = await stranger.me();
    expect(await stranger.ask('DELETE', '/me')).toEqual({ ok: true });
    expect(await db.get({ pk: `USER#${gone}`, sk: 'PROFILE' })).toBeNull();
  });
});
