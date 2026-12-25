import type { AddressInfo } from 'node:net';
import { FOREVER, STAFF_FRESH_MS, type AdminLogLine, type StaffRole } from '@kammelhom/engine';
import type { Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config.js';
import { createKammelhomServer, type KammelhomServerInstance } from '../src/app.js';
import { Sessions } from '../src/auth/sessions.js';
import { Leagues } from '../src/leagues/leagues.js';
import { isFineName, withoutBadWords } from '../src/net/words.js';
import { Accounts, profileKey, type Profile } from '../src/store/accounts.js';
import { update } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { tellAboutTickets } from '../src/support/news.js';
import { clientPages, ask, createClient } from './helpers.js';

const clientDistPath = clientPages();

const DAY = 86_400_000;
let db: MemoryDb;
let accounts: Accounts;
let sessions: Sessions;
let server: KammelhomServerInstance;
let url: string;
let open: Socket[];

/** Somebody with an account. `staffAt`: when they signed in for the admin page. */
async function person(name: string, staffAt: number | null = Date.now(), method: 'discord' | 'google' | 'email' = 'discord') {
  const id = await accounts.signIn({ method, subject: `${method}-${name}`, label: name, name });
  const login = `${method}:${method}-${name}`;
  const token = await sessions.start(id, method, undefined, undefined, staffAt === null ? undefined : { at: staffAt, login });
  const http = async (how: string, path: string, body?: unknown, headers: Record<string, string> = { Cookie: `session=${token}`, Origin: url }) => {
    const res = await fetch(`${url}/api${path}`, {
      method: how,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    return (await res.json()) as any;
  };
  return { id, token, login, http, connect: () => (open.push(createClient(url, token)), open.at(-1)!) };
}
type Person = Awaited<ReturnType<typeof person>>;

let owner: Person;
const NAMES: Record<Exclude<StaffRole, 'owner'>, string> = { admin: 'Amal', moderator: 'Majed', tester: 'Talal' };
async function staff(role: Exclude<StaffRole, 'owner'>, name = NAMES[role]) {
  const someone = await person(name);
  expect(await owner.http('POST', '/admin/team', { id: someone.id, role, login: `discord-${name}` })).toMatchObject({ ok: true });
  return someone;
}
const reportOn = async (about: Person, by: Person, table = 'T1@1', said = ['bad words']) => {
  await server.roomManager.ranked.matches.report(table, by.id, about.id, 'abuse', said);
  const { reports } = await owner.http('GET', '/admin/reports');
  return (reports as { id: string; about: { id: string } }[]).find((r) => r.about.id === about.id)!.id;
};

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  [db, open] = [new MemoryDb(), []];
  accounts = new Accounts(db, new Leagues(db));
  sessions = new Sessions(db, accounts);
  config.ownerLogins.add('discord:discord-Boss');
  server = createKammelhomServer({ db, clientDistPath });
  await new Promise<void>((r) => server.httpServer.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  owner = await person('Boss');
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  config.ownerLogins.clear();
  config.developersOnly = false;
  open.forEach((s) => s.disconnect());
  await server.close();
});

describe('the dev site switch', () => {
  it('is for the owner only, and asks GitHub once at a time', async () => {
    const before = { ...config };
    Object.assign(config, { devSite: 'https://dev.test', githubRepo: 'a/b', githubSwitchToken: 'key' });
    const real = globalThis.fetch;
    const sent: unknown[] = [];
    let running = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (to, init) => {
      const address = String(to);
      if (address.startsWith('https://dev.test')) return new Response('', { status: 503 });
      if (!address.startsWith('https://api.github.com/repos/a/b/actions/workflows/dev-site.yml/')) return real(to, init);
      if (init?.method !== 'POST') return Response.json({ workflow_runs: running ? [{ status: 'in_progress' }] : [] });
      sent.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    });
    const again = createKammelhomServer({ db, clientDistPath });
    try {
      await new Promise<void>((r) => again.httpServer.listen(0, '127.0.0.1', () => r()));
      url = `http://127.0.0.1:${(again.httpServer.address() as AddressInfo).port}`;
      const boss = await person('Boss');
      expect(await boss.http('GET', '/admin/dev-site')).toMatchObject({ ok: true, awake: false, changing: false, canSwitch: true });
      running = true;
      expect(await boss.http('POST', '/admin/dev-site', { awake: true })).toMatchObject({ code: 'ALREADY_DONE' });
      running = false;
      expect(await boss.http('POST', '/admin/dev-site', { awake: 'yes' })).toMatchObject({ code: 'INVALID' });
      expect(await boss.http('POST', '/admin/dev-site', { awake: true })).toEqual({ ok: true });
      expect(await boss.http('POST', '/admin/dev-site', { awake: false })).toMatchObject({ code: 'ALREADY_DONE' });
      expect(sent).toEqual([{ ref: 'main', inputs: { action: 'wake' } }]);
      owner = boss;
      const admin = await staff('admin');
      expect(await admin.http('GET', '/admin/dev-site')).toMatchObject({ code: 'NOT_ALLOWED' });
      expect(await admin.http('POST', '/admin/dev-site', { awake: false })).toMatchObject({ code: 'NOT_ALLOWED' });
    } finally {
      Object.assign(config, before);
      await again.close();
    }
  });
});

describe('who gets in', () => {
  it('needs a sign-in for the admin page, with the login of the role', async () => {
    const role = async (p: Person) => (await p.http('GET', '/admin/me')).role;
    expect(await role(owner)).toBe('owner');
    expect(await role(await person('Boss', null))).toBeNull();
    expect(await (await person('Boss', null)).http('GET', '/admin/me')).toMatchObject({ needsSignIn: true });
    expect(await role(await person('Boss', Date.now() - 12 * 3_600_000))).toBeNull();
    expect(await (await person('Someone')).http('GET', '/admin/me')).toEqual({ ok: false, code: 'NOT_FOUND' });

    // Whoever stole the password adds a login of their own: it opens the game, not this
    await accounts.link(owner.id, { method: 'google', subject: 'thief', label: 'x' });
    const login = 'google:thief';
    const token = await sessions.start(owner.id, 'google', undefined, undefined, { at: Date.now(), login });
    const thief = { Cookie: `session=${token}`, Origin: url };
    expect(await owner.http('GET', '/admin/me', undefined, thief)).toMatchObject({ role: null });
    expect(await owner.http('GET', '/admin/log', undefined, thief)).toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('refuses sessions of the Activity, and changes from other pages', async () => {
    const id = (await person('Someone')).id;
    expect(await owner.http('GET', '/admin/team', undefined, { Authorization: `Bearer ${owner.token}` })).toMatchObject({ code: 'NOT_ALLOWED' });
    const body = { id, role: 'admin' };
    for (const Origin of ['https://evil.test', undefined]) {
      const headers = { Cookie: `session=${owner.token}`, ...(Origin && { Origin }) };
      expect(await owner.http('POST', '/admin/team', body, headers)).toMatchObject({ code: 'NOT_ALLOWED' });
    }
  });

  it('gives every role only what it may do', async () => {
    const target = await person('Target', null);
    const report = await reportOn(target, await person('Good', null));
    const routes: [how: string, path: string, body: unknown, allowed: StaffRole[]][] = [
      ['GET', '/admin/overview', undefined, ['tester', 'moderator', 'admin', 'owner']],
      ['GET', '/admin/log', undefined, ['tester', 'moderator', 'admin', 'owner']],
      ['GET', '/admin/reports', undefined, ['moderator', 'admin', 'owner']],
      ['GET', `/admin/reports/${report}`, undefined, ['moderator', 'admin', 'owner']],
      ['GET', '/admin/players?name=t', undefined, ['admin', 'owner']],
      ['GET', `/admin/players/${target.id}`, undefined, ['admin', 'owner']],
      ['GET', `/admin/players/${target.id}/matches`, undefined, ['admin', 'owner']],
      ['POST', `/admin/players/${target.id}`, { action: 'note', text: 'x' }, ['admin', 'owner']],
      ['GET', '/admin/seasons', undefined, ['admin', 'owner']],
      ['POST', '/admin/seasons', {}, ['admin', 'owner']],
      ['PATCH', '/admin/seasons/1', {}, ['admin', 'owner']],
      ['GET', '/admin/support', undefined, ['admin', 'owner']],
      ['POST', '/admin/support/1/answer', {}, ['admin', 'owner']],
      ['POST', '/admin/support/1/publish', {}, ['owner']],
      ['GET', '/admin/team', undefined, ['owner']],
      ['GET', `/admin/team/find?id=${target.id}`, undefined, ['owner']],
      ['POST', '/admin/team', { id: target.id, role: null }, ['owner']],
      ['POST', `/admin/reports/${report}/undo`, undefined, []],
      ['POST', `/admin/reports/${report}/decide`, undefined, ['moderator', 'admin', 'owner']],
    ];
    const people = { owner, admin: await staff('admin'), moderator: await staff('moderator'), tester: await staff('tester') };
    // More requests than one address may make at once
    vi.useFakeTimers({ toFake: ['Date'] });
    for (const [how, path, body, allowed] of routes) {
      vi.advanceTimersByTime(2000);
      expect((await target.http(how, path, body)).code, `${how} ${path} nobody`).toBe('NOT_FOUND');
      for (const [role, someone] of Object.entries(people)) {
        const { code } = await someone.http(how, path, body);
        expect(code, `${how} ${path} ${role}`).not.toBe('LIMIT');
        expect(code !== 'NOT_ALLOWED', `${how} ${path} ${role}`).toBe(allowed.includes(role as StaffRole));
      }
    }
  });
});

describe('the page', () => {
  const open = async (path: string, token?: string) => {
    const res = await fetch(url + path, { redirect: 'manual', headers: { accept: 'text/html', ...(token && { cookie: `session=${token}` }) } });
    return { status: res.status, to: res.headers.get('location'), text: await res.text(), policy: res.headers.get('content-security-policy') };
  };

  it('looks like any wrong address to whoever has no role', async () => {
    const wrong = await open('/nothing-here');
    expect(wrong).toMatchObject({ status: 404, to: null, policy: null });
    const tokens = [undefined, await sessions.start(await accounts.createGuest()), (await person('Someone')).token];
    for (const token of tokens) {
      for (const path of ['/admin', '/admin.html', '/admin/', '/admin%2Ehtml', '/404.html']) expect(await open(path, token), path).toEqual(wrong);
    }
  });

  it('opens for staff, and sends them to sign in again when it was long ago, but only once', async () => {
    expect(await open('/admin', owner.token)).toMatchObject({ status: 200, policy: expect.stringContaining("frame-ancestors 'none'") });
    const old = await person('Boss', null);
    expect(await open('/admin', old.token)).toMatchObject({ status: 302, to: '/api/auth/discord/start?staff=1' });
    expect(await open('/admin?signin=done', old.token)).toMatchObject({ status: 404 });
  });
});

describe('the team', () => {
  it('ties a role to a login, and takes it away at once', async () => {
    const mod = await staff('moderator');
    expect((await owner.http('GET', '/admin/team')).members).toMatchObject([{ id: mod.id, name: 'Majed', role: 'moderator', by: 'Boss' }]);
    expect(await mod.http('GET', '/admin/reports')).toMatchObject({ ok: true });
    await owner.http('POST', '/admin/team', { id: mod.id, role: null });
    expect(await mod.http('GET', '/admin/reports')).toMatchObject({ code: 'NOT_FOUND' });
    expect((await owner.http('GET', '/admin/team')).members).toEqual([]);
  });

  it('gives no role without Discord or Google, none to the owner, and no second owner', async () => {
    const byMail = await person('Mail', null, 'email');
    expect((await owner.http('GET', `/admin/team/find?id=${byMail.id}`)).person.login).toBeNull();
    expect(await owner.http('POST', '/admin/team', { id: byMail.id, role: 'admin' })).toMatchObject({ code: 'INVALID' });
    expect(await owner.http('POST', '/admin/team', { id: owner.id, role: null })).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(await owner.http('POST', '/admin/team', { id: (await person('A')).id, role: 'owner' })).toMatchObject({ code: 'INVALID' });
  });

  it('asks for a new sign-in after a while, and changes nothing on dev', async () => {
    const { id } = await person('Someone');
    const old = await person('Boss', Date.now() - STAFF_FRESH_MS - 1000);
    expect(await old.http('GET', '/admin/team')).toMatchObject({ ok: true });
    expect(await old.http('POST', '/admin/team', { id, role: 'tester', login: 'discord-Someone' })).toMatchObject({ code: 'FRESH_SIGN_IN' });
    config.developersOnly = true;
    expect(await owner.http('POST', '/admin/team', { id, role: 'tester' })).toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('never moves to another login, also not when the owner saves again', async () => {
    const mod = await staff('moderator');
    // Whoever took over the account swaps the logins
    await accounts.link(mod.id, { method: 'google', subject: 'thief', label: 'Majed' });
    await accounts.unlink(mod.id, 'discord');
    await accounts.link(mod.id, { method: 'discord', subject: 'thief', label: 'Majed' });
    const { person: shown } = await owner.http('GET', `/admin/team/find?id=${mod.id}`);
    expect(shown).toMatchObject({ moved: true, login: { id: 'thief' } });
    const give = (login: string) => owner.http('POST', '/admin/team', { id: mod.id, role: 'admin', login });
    expect(await give('thief')).toMatchObject({ code: 'NOT_ALLOWED' });
    await owner.http('POST', '/admin/team', { id: mod.id, role: null });
    expect(await give('discord-Majed')).toMatchObject({ code: 'ALREADY_DONE' });
  });

  it('ends with the account', async () => {
    const mod = await staff('moderator');
    await accounts.requestDeletion(mod.id);
    expect((await owner.http('GET', '/admin/team')).members).toEqual([]);
    // Coming back brings the account back, not the role
    expect(await (await person('Majed')).http('GET', '/admin/me')).toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('reports', () => {
  it('punishes and closes together, at the table where they sit, and takes it back', async () => {
    const [bad, good, mod] = [await person('Badr'), await person('Good'), await staff('moderator')];
    const [a, b] = [bad.connect(), good.connect()];
    const { roomId } = await ask<{ roomId: string }>(a, 'room:join', { settings: {} });
    await ask(b, 'room:join', { roomId });
    let said: string[] = [];
    b.on('room:meta', (m: { chat: { text: string }[] }) => (said = m.chat.map((c) => c.text)));
    expect((await ask(a, 'chat:send', 'you fuuuck')).ok).toBe(true);
    await vi.waitFor(() => expect(said).toContain('you ***'));
    expect((await ask(b, 'player:report', { seat: 0, reason: 'abuse' })).ok).toBe(true);

    const [report] = (await mod.http('GET', '/admin/reports')).reports;
    expect(report).toMatchObject({ about: { id: bad.id, name: 'Badr' }, reason: 'abuse', table: 'friends', said: ['you ***'] });
    expect(report.by).toBeUndefined();
    expect((await owner.http('GET', '/admin/reports')).reports[0].by).toMatchObject({ name: 'Good' });

    const until = Date.now() + DAY;
    const { report: done } = await mod.http('POST', `/admin/reports/${report.id}/decide`, { action: 'mute', until });
    expect(done.decision).toMatchObject({ by: 'Majed', action: 'mute', until, canUndo: true });
    expect((await ask(a, 'chat:send', 'hello')).ok).toBe(false);
    expect(await owner.http('POST', `/admin/reports/${report.id}/decide`, { action: 'nothing' })).toMatchObject({ code: 'ALREADY_DONE' });
    expect((await mod.http('GET', '/admin/reports')).reports).toEqual([]);
    expect((await mod.http('GET', '/admin/reports?closed=1')).reports).toHaveLength(1);

    expect(await owner.http('POST', `/admin/reports/${report.id}/undo`)).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(await mod.http('POST', `/admin/reports/${report.id}/undo`)).toMatchObject({ ok: true });
    expect((await ask(a, 'chat:send', 'hello')).ok).toBe(true);
    expect((await mod.http('GET', '/admin/reports')).reports).toHaveLength(1);
    expect((await mod.http('GET', '/admin/log')).log.map((l: AdminLogLine) => l.action)).toEqual(['undo', 'mute']);
  });

  it('undoes only what nobody changed since', async () => {
    const [bad, mod] = [await person('Badr'), await staff('moderator')];
    const id = await reportOn(bad, await person('Good'));
    await mod.http('POST', `/admin/reports/${id}/decide`, { action: 'ban', until: Date.now() + DAY });
    await owner.http('POST', `/admin/players/${bad.id}`, { action: 'ban', until: FOREVER });
    await mod.http('POST', `/admin/reports/${id}/undo`);
    expect((await accounts.get(bad.id))!.bannedUntil).toBe(FOREVER);
  });

  it('lets only one of two decide', async () => {
    const [bad, mod, admin] = [await person('Badr'), await staff('moderator'), await staff('admin')];
    const id = await reportOn(bad, await person('Good'));
    const answers = await Promise.all([
      mod.http('POST', `/admin/reports/${id}/decide`, { action: 'ban', until: Date.now() + DAY }),
      admin.http('POST', `/admin/reports/${id}/decide`, { action: 'nothing' }),
    ]);
    expect(answers.map((a) => a.code ?? 'ok').sort()).toEqual(['ALREADY_DONE', 'ok']);
    expect((await owner.http('GET', `/admin/players/${bad.id}`)).log).toHaveLength(1);
  });

  it('keeps moderators to a week, and to reports that are not about them', async () => {
    const [bad, good, mod] = [await person('Badr'), await person('Good'), await staff('moderator')];
    const id = await reportOn(bad, good);
    for (const until of [FOREVER, Date.now() + 8 * DAY]) {
      expect(await mod.http('POST', `/admin/reports/${id}/decide`, { action: 'ban', until })).toMatchObject({ code: 'NOT_ALLOWED' });
    }
    for (const body of [{ action: 'ban', until: 0 }, { action: 'signOut' }, { action: 'rankedBan', until: Date.now() + DAY }, {}]) {
      expect(await mod.http('POST', `/admin/reports/${id}/decide`, body)).toMatchObject({ code: 'INVALID' });
    }
    // About them, by them, or about someone of their rank or above
    const other = await staff('moderator', 'Other');
    for (const [about, by] of [[mod, good], [good, mod], [other, good], [owner, good]] as const) {
      const hidden = await reportOn(about, by, `T-${about.id}@1`).catch(() => null);
      expect((await mod.http('GET', '/admin/reports')).reports.map((r: { id: string }) => r.id)).toEqual([id]);
      if (hidden) expect(await mod.http('POST', `/admin/reports/${hidden}/decide`, { action: 'nothing' })).toMatchObject({ code: 'NOT_FOUND' });
    }
    // A longer ban that is already there stays
    await owner.http('POST', `/admin/players/${bad.id}`, { action: 'ban', until: FOREVER });
    expect(await mod.http('POST', `/admin/reports/${id}/decide`, { action: 'ban', until: Date.now() + DAY })).toMatchObject({ ok: true });
    expect((await accounts.get(bad.id))!.bannedUntil).toBe(FOREVER);
  });

  it('never tells moderators who reported, not even inside an id', async () => {
    const [bad, good, mod] = [await person('Badr'), await person('Good'), await staff('moderator')];
    for (let i = 0; i < 31; i++) await server.roomManager.ranked.matches.report(`T${i}@1`, good.id, bad.id, 'left');
    const list = await mod.http('GET', '/admin/reports');
    const { report } = await mod.http('GET', `/admin/reports/${list.reports[0].id}`);
    expect(list.next).toBeDefined();
    expect((await mod.http('GET', `/admin/reports?after=${list.next}`)).reports).toHaveLength(1);
    const texts = [list, report].flatMap((v) => JSON.stringify(v).match(/[\w-]{20,}/g)!);
    for (const text of texts) expect(text + Buffer.from(text, 'base64url').toString('latin1')).not.toContain(good.id);
    for (const forged of ['x', Buffer.from(JSON.stringify([`REPORT#T0@1`, `${good.id}#${bad.id}`])).toString('base64url')]) {
      expect(await mod.http('GET', `/admin/reports/${forged}`)).toMatchObject({ code: 'NOT_FOUND' });
    }
  });

  it('stops somebody who punishes too much', async () => {
    const [good, mod] = [await person('Good'), await staff('moderator')];
    const codes: string[] = [];
    for (let i = 0; i < 11; i++) {
      const id = await reportOn(await person(`Bad${i}`, null), good, `T${i}@1`);
      codes.push((await mod.http('POST', `/admin/reports/${id}/decide`, { action: 'mute', until: Date.now() + DAY })).code ?? 'ok');
    }
    expect(codes).toEqual([...Array(10).fill('ok'), 'LIMIT']);
  });
});

describe('players', () => {
  it('bans, renames, signs out and notes, with a record', async () => {
    const bad = await person('Badr');
    const a = bad.connect();
    const act = (body: object) => owner.http('POST', `/admin/players/${bad.id}`, body);
    await act({ action: 'ban', until: FOREVER });
    // No other people, but still the computer
    for (const [event, body] of [['room:join', { settings: {} }], ['quick:join', {}], ['queue:join', undefined]] as const) {
      expect(await ask(a, event, body)).toMatchObject({ ok: false, code: 'BANNED' });
    }
    expect((await ask(a, 'room:join', { soloBots: true, settings: {} })).ok).toBe(true);
    expect(await bad.http('PATCH', '/me', { name: 'New' })).toMatchObject({ code: 'BANNED' });

    await act({ action: 'rename', name: 'Player 5' });
    expect((await act({ action: 'rankedBan', until: FOREVER })).player).toMatchObject({ rankedBannedUntil: FOREVER });
    await act({ action: 'note', text: 'Came back twice' });
    await act({ action: 'ban', until: 0 });
    await act({ action: 'signOut' });
    expect(await bad.http('GET', '/me')).toMatchObject({ code: 'SIGN_IN_REQUIRED' });

    const { player, log } = await owner.http('GET', `/admin/players/${bad.id}`);
    expect(player).toMatchObject({ name: 'Player 5', methods: ['discord'] });
    expect(JSON.stringify(player)).not.toContain('discord-Badr');
    expect(log.map((l: AdminLogLine) => l.action)).toEqual(['signOut', 'ban', 'note', 'rankedBan', 'rename', 'ban']);
    expect(log[4]).toMatchObject({ by: { name: 'Boss' }, byRole: 'owner', oldName: 'Badr' });
    expect((await owner.http('GET', '/admin/players?name=player')).players.map((p: { id: string }) => p.id)).toEqual([bad.id]);
  });

  it('keeps a ban when the login leaves the account, and only for the login of a person', async () => {
    const bad = await person('Badr');
    const until = Date.now() + 30 * DAY;
    for (const action of ['ban', 'rankedBan']) await owner.http('POST', `/admin/players/${bad.id}`, { action, until });
    await owner.http('POST', `/admin/players/${bad.id}`, { action: 'mute', until: Date.now() + 1000 });
    const discord = { method: 'discord' as const, subject: 'discord-Badr', label: 'x' };
    const google = { method: 'google' as const, subject: 'g', label: 'g' };
    const standing = (id: string) => server.roomManager.ranked.matches.standing(id);

    // Deleted, and a week later signed in again
    await accounts.requestDeletion(bad.id);
    await accounts.removeDue(Date.now() + 8 * DAY);
    const again = await accounts.signIn(discord);
    expect(again).not.toBe(bad.id);
    expect(await accounts.get(again)).toMatchObject({ bannedUntil: until });
    expect((await standing(again)).bannedUntil).toBe(until);

    // Taken off the account, which stays banned too
    expect(await accounts.link(again, google)).toBe('linked');
    expect(await accounts.unlink(again, 'discord')).toBe('unlinked');
    expect((await accounts.get(again))!.bannedUntil).toBe(until);
    const third = await accounts.signIn(discord, await accounts.createGuest());
    expect((await accounts.get(third))!.bannedUntil).toBe(until);
    // Lifted there, it does not come back
    await owner.http('POST', `/admin/players/${third}`, { action: 'ban', until: 0 });
    await owner.http('POST', `/admin/players/${third}`, { action: 'rankedBan', until: 0 });
    await accounts.requestDeletion(third);
    await accounts.removeDue(Date.now() + 8 * DAY);
    expect((await accounts.get(await accounts.signIn(discord)))!.bannedUntil).toBeUndefined();
  });

  it('keeps the reason of a penalty until it was read, and takes it away with the penalty', async () => {
    const bad = await person('Badr');
    const act = (body: object) => owner.http('POST', `/admin/players/${bad.id}`, body);
    const told = async () => (await bad.http('GET', '/me')).told;
    await act({ action: 'ban', until: Date.now() + DAY, reason: 'x' });
    expect(await act({ action: 'tell', text: 'hello' })).toMatchObject({ code: 'ALREADY_DONE' });
    await act({ action: 'mute', until: 0 });
    expect(await told()).toMatchObject({ kind: 'ban' });
    await act({ action: 'ban', until: 0 });
    expect(await told()).toBeUndefined();
    expect(await act({ action: 'tell', text: 'hello' })).toMatchObject({ ok: true });
  });

  it('leaves whoever staff reported to others, also outside the report', async () => {
    const [bad, admin] = [await person('Badr'), await staff('admin')];
    await reportOn(bad, admin);
    const ban = { action: 'ban', until: Date.now() + DAY };
    expect(await admin.http('POST', `/admin/players/${bad.id}`, ban)).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(await owner.http('POST', `/admin/players/${bad.id}`, ban)).toMatchObject({ ok: true });
  });

  it('lists everybody, with filters, order and part of a name', async () => {
    const [bad, ,] = [await person('Badr', null), await person('Nabil', null), await staff('moderator')];
    await update<Profile>(db, profileKey(owner.id), (p) => p && { ...p, createdAt: 1 });
    await accounts.createGuest();
    await owner.http('POST', `/admin/players/${bad.id}`, { action: 'ban', until: Date.now() + DAY });
    const list = (query: string) => owner.http('GET', `/admin/players${query}`);
    const names = async (query: string) => ((await list(query)).players as { name: string }[]).map((p) => p.name);
    expect(await names('?sort=name')).toEqual(expect.arrayContaining(['Badr', 'Boss', 'Majed', 'Nabil', 'لاعب']));
    expect((await list('')).counts).toEqual({ all: 5, online: 0, members: 4, guests: 1, banned: 1, muted: 0, warned: 0, followed: 0, team: 2 });
    expect(await names('?show=banned')).toEqual(['Badr']);
    expect(await names('?name=BI')).toEqual(['Nabil']);
    expect(await names(`?name=${bad.id}`)).toEqual(['Badr']);
    expect((await names('?sort=new')).at(-1)).toBe('Boss');
    bad.connect();
    await vi.waitFor(async () => expect((await list('?show=online')).players).toMatchObject([{ name: 'Badr', online: true }]));
    expect(JSON.stringify(await list(''))).not.toContain('discord-');

    for (let i = 0; i < 50; i++) await accounts.createGuest();
    await owner.http('POST', `/admin/players/${bad.id}`, { action: 'ban', until: 0 }); // reads the list again
    const first = await list('');
    expect([first.players.length, first.next, first.total]).toEqual([50, 50, 55]);
    expect((await list('?after=50')).players).toHaveLength(5);
  });

  it('tells a player why, until they close it, and hides a picture for good', async () => {
    const bad = await person('Badr');
    const act = (body: object) => owner.http('POST', `/admin/players/${bad.id}`, body);
    const until = Date.now() + DAY;
    await act({ action: 'mute', until, reason: 'كلام سيء' });
    const { told } = await bad.http('GET', '/me');
    expect(told).toMatchObject({ kind: 'mute', text: 'كلام سيء', until });
    await bad.http('POST', '/me/told', { id: 'another' });
    expect((await bad.http('GET', '/me')).told).toBeDefined();
    await bad.http('POST', '/me/told', { id: told.id });
    expect((await bad.http('GET', '/me')).told).toBeUndefined();

    const picture = { method: 'discord' as const, subject: 'discord-Badr', label: 'x', avatarUrl: 'https://cdn.discordapp.com/x.png' };
    await accounts.signIn(picture);
    expect((await act({ action: 'hidePicture' })).player).toMatchObject({ pictureHidden: true });
    await accounts.signIn(picture);
    expect((await accounts.get(bad.id))!.avatarUrl).toBeUndefined();
    await act({ action: 'showPicture' });
    await accounts.signIn(picture);
    expect((await accounts.get(bad.id))!.avatarUrl).toBe(picture.avatarUrl);
  });

  it('protects staff from their own rank and below, also from a new name', async () => {
    const [admin, other] = [await staff('admin'), await staff('admin', 'Other')];
    for (const id of [admin.id, other.id, owner.id]) {
      for (const body of [{ action: 'ban', until: Date.now() + DAY }, { action: 'rename', name: 'X' }, { action: 'signOut' }]) {
        expect(await admin.http('POST', `/admin/players/${id}`, body)).toMatchObject({ code: 'NOT_ALLOWED' });
      }
    }
    expect(await owner.http('POST', `/admin/players/${admin.id}`, { action: 'mute', until: Date.now() + DAY })).toMatchObject({ ok: true });
  });

  it('hides from admins what is written about them', async () => {
    const admin = await staff('admin');
    await owner.http('POST', `/admin/players/${admin.id}`, { action: 'note', text: 'secret' });
    expect((await admin.http('GET', `/admin/players/${admin.id}`)).log).toEqual([]);
    expect(JSON.stringify(await admin.http('GET', '/admin/log'))).not.toContain('secret');
    expect((await owner.http('GET', `/admin/players/${admin.id}`)).log[0]).toMatchObject({ text: 'secret' });
  });

  it('keeps a ban when the login moves to a new account', async () => {
    const bad = await person('Badr');
    await owner.http('POST', `/admin/players/${bad.id}`, { action: 'ban', until: FOREVER });
    const guest = await accounts.createGuest();
    expect(await accounts.link(guest, { method: 'discord', subject: 'discord-Badr', label: 'x' })).toBe('USED_BY_OTHER');
    expect(await accounts.get(bad.id)).toMatchObject({ bannedUntil: FOREVER });
  });

  it('asks for a new sign-in before a long ban', async () => {
    const old = await person('Boss', Date.now() - STAFF_FRESH_MS - 1000);
    const { id } = await person('Badr');
    expect(await old.http('POST', `/admin/players/${id}`, { action: 'ban', until: FOREVER })).toMatchObject({ code: 'FRESH_SIGN_IN' });
    expect(await old.http('POST', `/admin/players/${id}`, { action: 'ban', until: Date.now() + DAY })).toMatchObject({ ok: true });
  });
});

describe('warnings, the watch list and many at once', () => {
  it('counts warnings, waits until one was read, and takes it back with its report', async () => {
    const [player, by] = [await person('Badr'), await person('Yara')];
    const moderator = await staff('moderator');
    const warn = { action: 'warn', text: 'Please play fair' };
    const id = await reportOn(player, by);
    expect(await moderator.http('POST', `/admin/reports/${id}/decide`, warn)).toMatchObject({ ok: true, report: { decision: { action: 'warn' } } });
    expect((await player.http('GET', '/me')).told).toMatchObject({ kind: 'warn', text: 'Please play fair' });
    expect(await owner.http('POST', `/admin/players/${player.id}`, warn)).toMatchObject({ code: 'ALREADY_DONE' });
    expect((await owner.http('GET', `/admin/players/${player.id}`)).player.warnings).toHaveLength(1);
    expect(await moderator.http('POST', `/admin/reports/${id}/undo`)).toMatchObject({ ok: true });
    expect((await owner.http('GET', `/admin/players/${player.id}`)).player.warnings).toBeUndefined();
    expect((await player.http('GET', '/me')).told).toBeUndefined();

    expect(await owner.http('POST', `/admin/players/${player.id}`, warn)).toMatchObject({ player: { warnings: [expect.any(Number)] } });
    await update<Profile>(db, profileKey(player.id), (p) => p && { ...p, warnings: [Date.now() - 91 * DAY], told: undefined });
    expect((await owner.http('GET', `/admin/players/${player.id}`)).player.warnings).toBeUndefined();
  });

  it('keeps the watch list from the player', async () => {
    const player = await person('Badr');
    expect(await owner.http('POST', `/admin/players/${player.id}`, { action: 'follow' })).toMatchObject({ player: { followed: true } });
    expect((await owner.http('GET', '/admin/players?show=followed')).players).toMatchObject([{ id: player.id }]);
    expect(JSON.stringify([await accounts.export(player.id), await player.http('GET', '/me')])).not.toContain('followed');
    expect((await owner.http('POST', `/admin/players/${player.id}`, { action: 'unfollow' })).player.followed).toBeUndefined();
  });

  it('acts on up to 20, says on whom it failed, and keeps ranks for the owner', async () => {
    const [a, b] = [await person('Badr'), await person('Yara')];
    const admin = await staff('admin');
    const many = (ids: string[], what: unknown, who = admin) => who.http('POST', '/admin/players/many', { ids, what });
    const mute = { action: 'mute', until: Date.now() + DAY };
    expect(await many([a.id, b.id, a.id, owner.id, 'nobody'], mute)).toEqual({
      ok: true,
      failed: [{ id: owner.id, code: 'NOT_ALLOWED' }, { id: 'nobody', code: 'NOT_FOUND' }],
    });
    for (const p of [a, b]) expect((await accounts.get(p.id))!.mutedUntil).toBe(mute.until);
    for (const [ids, what] of [[[], mute], [Array(21).fill(a.id), mute], [[a.id], { action: 'rename', name: 'x' }], [[a.id], { action: 'points', points: 5, text: 'x' }], ['x', mute]]) {
      expect(await many(ids as string[], what)).toMatchObject({ code: 'INVALID' });
    }
    expect(await many([a.id], mute, await staff('moderator'))).toMatchObject({ code: 'NOT_ALLOWED' });

    const reset = { action: 'resetRank', text: 'Cheating' };
    expect(await admin.http('POST', `/admin/players/${a.id}`, reset)).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(await owner.http('POST', `/admin/players/${owner.id}`, reset)).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(await owner.http('POST', `/admin/players/${a.id}`, reset)).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('changes points with a reason the player reads', async () => {
    const four = await Promise.all(['Badr', 'Yara', 'Reem', 'Saad'].map((n) => person(n)));
    const { matches, seasons } = server.roomManager.ranked;
    for (let i = 0; i < 6; i++) {
      const matchId = `M${i}`;
      const seats = four.map(({ id }) => ({ userId: id, since: 1, mu: 1000, sigma: 250 }));
      await matches.start(matchId, seats as never, 4, (await seasons.current())!);
      await matches.finish(matchId, { winner: 'us', left: [], score: [160, 90], seed: 's' });
    }
    const [{ id, http }] = four;
    const { rank } = await owner.http('GET', `/admin/players/${id}/more`);
    expect(rank).toMatchObject({ games: 6, wins: 6, placementsLeft: 0 });
    const what = { action: 'points', points: rank.points + 50, text: 'A mistake of ours' };
    expect(await owner.http('POST', `/admin/players/${id}`, what)).toMatchObject({ ok: true });
    expect((await owner.http('GET', `/admin/players/${id}/more`)).rank.points).toBe(rank.points + 50);
    expect((await http('GET', '/me')).told).toMatchObject({ kind: 'points', text: 'A mistake of ours' });
    const [line] = (await owner.http('GET', '/admin/log')).log as AdminLogLine[];
    expect(line).toMatchObject({ action: 'points', points: [rank.points, rank.points + 50] });
    expect(await owner.http('POST', `/admin/players/${id}`, { action: 'resetRank', text: 'x' })).toMatchObject({ ok: true });
    expect((await owner.http('GET', `/admin/players/${id}/more`)).rank).toBeNull();
  });
});

it('keeps no name of a deleted player in the history', async () => {
  const bad = await person('Badr');
  await owner.http('POST', `/admin/reports/${await reportOn(bad, await person('Good'))}/decide`, { action: 'rename', name: 'Player 5' });
  await owner.http('POST', `/admin/players/${bad.id}`, { action: 'note', text: 'Badr again' });
  await accounts.requestDeletion(bad.id);
  await update<Profile>(db, profileKey(bad.id), (p) => p && { ...p, deleteAt: 1, gsk: '1' });
  await accounts.removeDue();
  const { log } = await owner.http('GET', '/admin/log');
  expect(log).toHaveLength(2);
  expect(JSON.stringify(log)).not.toContain('Badr');
  const { items } = await db.queryIndex('REPORTS#CLOSED');
  expect(items).toHaveLength(1);
  expect(JSON.stringify(items)).not.toContain('Badr');
});

it('plans and changes seasons', async () => {
  const current = (await server.roomManager.ranked.seasons.current())!;
  const plan = { name: 'موسم الشتاء', startsAt: current.endsAt, endsAt: current.endsAt + 1e9 };
  expect(await owner.http('POST', '/admin/seasons', plan)).toMatchObject({ ok: true, season: { id: 1, name: 'موسم الشتاء', test: false } });
  expect(await owner.http('POST', '/admin/seasons', plan)).toMatchObject({ ok: false, code: 'INVALID' });
  const change = (body: object) => owner.http('PATCH', `/admin/seasons/${current.id}`, body);
  expect(await change({ name: 'تجربة' })).toMatchObject({ ok: true, season: { name: 'تجربة' } });
  for (const body of [{ startsAt: 5 }, { endsAt: 'soon' }]) expect(await change(body)).toMatchObject({ code: 'INVALID' });
  expect((await owner.http('GET', '/admin/log')).log.map((l: AdminLogLine) => l.text)).toEqual(['تجربة', 'موسم الشتاء']);
});

it('fills days without anyone with zeros', async () => {
  const { days } = await owner.http('GET', '/admin/overview?days=5');
  expect(days).toHaveLength(5);
  expect(days[0]).toMatchObject({ visitors: 0, started: {} });
  expect(days[0].day < days[4].day).toBe(true);
});

it('refuses bad names and ours, and leaves good words alone', async () => {
  for (const name of ['Fuck you', 'f.u.c.k', 'شَرْمُوطة', 'شـرمـوط', 'Admin', 'كمّلهم', 'Kammelhom Team', 'يا زب']) expect(isFineName(name), name).toBe(false);
  for (const name of ['زبدة', 'عبدالله', 'Dickson', 'كسرى', 'مكسب', 'زبيدي', 'Nigeria', 'Essex', 'أبو نايف', 'تكنيك', 'خالد 7', 'A B C']) expect(isFineName(name), name).toBe(true);
  expect(withoutBadWords('العب زين يا بطل، كسرت الكاسة')).toBe('العب زين يا بطل، كسرت الكاسة');
  expect(await (await person('Plain')).http('PATCH', '/me', { name: 'fuck' })).toMatchObject({ code: 'BAD_NAME' });
  expect((await accounts.get((await person('whore')).id))!.displayName).toBe('لاعب');
});

describe('support', () => {
  const details = { version: 'abc', screen: 'menu/home', language: 'ar', device: 'Chrome, Android' };
  const write = (p: Person, text = 'The sound stops', kind = 'bug') => p.http('POST', '/support', { kind, text, details });
  const list = async (p: Person, closed = false) => (await p.http('GET', `/admin/support${closed ? '?closed=1' : ''}`)).tickets as { id: string; text: string }[];
  const act = (p: Person, id: string, what: string, body: object) => p.http('POST', `/admin/support/${encodeURIComponent(id)}/${what}`, body);

  it('is a conversation that waits for whoever is next', async () => {
    const saad = await person('Saad');
    const socket = saad.connect();
    await new Promise((done) => socket.on('connect', () => done(null)));
    const told = new Promise((done) => socket.on('staff:told', () => done(true)));
    const { ticket } = await write(saad, 'The sound stops\nsince yesterday, saad@mail.test');
    expect(ticket).toMatchObject({ kind: 'bug', waiting: true, lines: [{ text: 'The sound stops\nsince yesterday, [email]' }] });
    expect(await owner.http('GET', '/admin/overview')).toMatchObject({ tickets: 1 });

    const [{ id }] = await list(owner);
    const opened = (await owner.http('GET', `/admin/support/${encodeURIComponent(id)}`)).ticket;
    expect(opened).toMatchObject({ guest: false, by: { name: 'Saad' }, details, player: { methods: ['discord'] }, waiting: true });
    const noted = (await act(owner, id, 'note', { v: opened.v, text: 'secret note' })).ticket;
    expect(await act(owner, id, 'answer', { v: opened.v, text: 'too late' })).toMatchObject({ code: 'ALREADY_DONE' });
    const answered = await act(owner, id, 'answer', { v: noted.v, text: 'Fixed!' });
    expect(answered.ticket).toMatchObject({ waiting: false, lines: [{}, { staff: 'Boss', text: 'Fixed!' }], notes: [{ by: 'Boss' }] });
    expect(await told).toBe(true);
    expect(await list(owner)).toEqual([]);
    expect(await list(owner, true)).toHaveLength(1);

    expect((await saad.http('GET', '/me')).unreadTickets).toBe(1);
    const mine = await saad.http('GET', '/support');
    expect(mine.tickets).toMatchObject([{ waiting: false, unread: true, lines: [{}, { staff: true }] }]);
    for (const answer of [mine, await saad.http('GET', '/me/export')]) {
      expect(JSON.stringify(answer)).toContain('Fixed!');
      expect(JSON.stringify(answer)).not.toMatch(new RegExp(`secret note|Boss|${owner.id}`));
    }
    const path = `/support/${encodeURIComponent(ticket.id)}`;
    await saad.http('POST', `${path}/read`);
    expect((await saad.http('GET', '/me')).unreadTickets).toBeUndefined();
    expect(await saad.http('POST', `${path}/reply`, { text: 'Not yet', seen: 1 })).toMatchObject({ code: 'ALREADY_DONE' });
    expect(await saad.http('POST', `${path}/reply`, { text: 'Not yet', seen: 2 })).toMatchObject({ ticket: { waiting: true } });
    expect(await list(owner)).toHaveLength(1);

    // Nobody else reaches it, and the log does not say what was written
    const other = await person('Other');
    expect(await other.http('POST', `${path}/reply`, { text: 'x', seen: 3 })).toMatchObject({ code: 'NOT_FOUND' });
    expect((await other.http('GET', '/support')).tickets).toEqual([]);
    const { log } = await owner.http('GET', '/admin/log');
    expect(log).toMatchObject([{ action: 'answer', about: { name: 'Saad' } }]);
    expect(JSON.stringify(log)).not.toContain('Fixed');
  });

  it('is open to banned players, with a limit', async () => {
    const banned = await person('Banned');
    await owner.http('POST', `/admin/players/${banned.id}`, { action: 'ban', until: Date.now() + DAY });
    expect(await write(banned, 'Why?', 'account')).toMatchObject({ ok: true });
    for (const bad of ['', '   ', 7]) expect(await write(banned, bad as string)).toMatchObject({ code: 'INVALID' });
    expect(await write(banned, 'x', 'cheating')).toMatchObject({ code: 'INVALID' });
    await write(banned);
    await write(banned);
    expect(await write(banned)).toMatchObject({ code: 'FULL' });
    const [{ id }] = await list(owner);
    await act(owner, id, 'close', { v: 1 });
    expect(await write(banned)).toMatchObject({ code: 'LIMIT' });
  });

  it('hides from admins what their equals wrote, and takes no made-up ids', async () => {
    const [amal, omar, saad] = [await staff('admin'), await staff('admin', 'Omar'), await person('Saad')];
    await write(omar, 'About Amal');
    await write(saad);
    expect((await list(owner)).map((r) => r.text)).toEqual(['About Amal', 'The sound stops']);
    expect((await list(amal)).map((r) => r.text)).toEqual(['The sound stops']);
    const [{ id }] = await list(owner);
    expect(await amal.http('GET', `/admin/support/${encodeURIComponent(id)}`)).toMatchObject({ code: 'NOT_FOUND' });
    expect(await owner.http('GET', '/admin/support/abc')).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('publishes once, in the words of the owner, and only after a fresh sign-in', async () => {
    await write(await person('Saad'), 'My name is Saad and the sound stops');
    const [{ id }] = await list(owner);
    const old = await person('Boss', Date.now() - STAFF_FRESH_MS - 1000);
    expect(await act(old, id, 'publish', { v: 1, text: 'Sound stops' })).toMatchObject({ code: 'FRESH_SIGN_IN' });
    expect(await act(owner, id, 'publish', { v: 1, text: ' ' })).toMatchObject({ code: 'INVALID' });
    const { ticket } = await act(owner, id, 'publish', { v: 1, text: 'Sound stops' });
    expect(ticket).toMatchObject({ published: true, waiting: true });
    expect(await act(owner, id, 'publish', { v: ticket.v, text: 'Again' })).toMatchObject({ code: 'INVALID' });
    const { problems } = await owner.http('GET', '/admin/problems');
    expect(problems).toMatchObject([{ kind: 'bug', text: 'Sound stops' }]);
    expect(JSON.stringify(problems)).not.toContain('Saad');
  });

  it('goes with the account', async () => {
    const saad = await person('Saad');
    await write(saad);
    await accounts.requestDeletion(saad.id);
    await accounts.removeDue(Date.now() + 8 * DAY);
    expect(await list(owner)).toEqual([]);
  });

  it('tells the staff channel how many came, once an hour, and nothing of what they say', async () => {
    const before = { discordBotToken: config.discordBotToken, discordStaffChannel: config.discordStaffChannel };
    Object.assign(config, { discordBotToken: 'token', discordStaffChannel: '77' });
    const real = globalThis.fetch;
    const sent: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (to, init) => {
      if (!String(to).startsWith('https://discord.com')) return real(to, init);
      sent.push(JSON.parse(String(init?.body)).content);
      return Response.json({});
    });
    try {
      const saad = await person('Saad');
      await write(saad);
      await write(saad, 'Help', 'account');
      await tellAboutTickets(db);
      await write(saad, 'More');
      await tellAboutTickets(db);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain('2 new (1 account, 1 problems), 2 waiting');
      expect(sent[0]).not.toMatch(/Saad|Help|sound/);
      await tellAboutTickets(db, Date.now() + 2 * 3_600_000);
      await tellAboutTickets(db, Date.now() + 4 * 3_600_000);
      expect(sent).toHaveLength(2);
      expect(sent[1]).toContain('1 new');
    } finally {
      Object.assign(config, before);
    }
  });
});
