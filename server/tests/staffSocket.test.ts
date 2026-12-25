import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { AdminGames, StaffOverview, StaffRole, WatchedGame } from '@kammelhom/engine';
import { io, type Socket } from 'socket.io-client';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminLog } from '../src/admin/log.js';
import { gameServerRoutes } from '../src/admin/gameServer.js';
import { restartRoutes } from '../src/admin/restart.js';
import { keyedHash, seal } from '../src/auth/crypto.js';
import { findSession } from '../src/auth/http.js';
import { Sessions, type Session } from '../src/auth/sessions.js';
import { config } from '../src/config.js';
import { Leagues } from '../src/leagues/leagues.js';
import { createPass, livePassRoutes, readPass } from '../src/live/staffPass.js';
import { StaffLive } from '../src/live/staffSocket.js';
import type { RoomManager } from '../src/rooms/RoomManager.js';
import { Accounts, type Profile } from '../src/store/accounts.js';
import { update } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { ask, sleep } from './helpers.js';
import { twoGameServers } from './liveHelpers.js';
import { connectAs, newMember, type Contestant } from './rankedHelpers.js';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const undo of cleanups.splice(0).reverse()) await undo();
  config.ownerLogins.clear();
  vi.restoreAllMocks();
});

/** What the page of a member of staff received. */
interface Page {
  socket: Socket;
  overview?: StaffOverview;
  games?: AdminGames;
  seen: WatchedGame[];
  over?: string;
}

async function twoServers(door: ConstructorParameters<typeof StaffLive>[0]['door'] = null) {
  const db = new MemoryDb();
  const accounts = new Accounts(db, new Leagues(db));
  const sessions = new Sessions(db, accounts);
  const log = new AdminLog(db, accounts);
  const servers = await twoGameServers(db, cleanups);
  const [a, b] = servers.map((s) => ({ ...s, live: new StaffLive({ io: s.io, db, accounts, rooms: s.rooms, log, door }) }));

  const player = async (at: { url: string }, id: string): Promise<Contestant> => {
    const c = await connectAs(at.url, await newMember(db, id), id);
    cleanups.push(() => c.socket.disconnect());
    return c;
  };
  const setRole = (id: string, role: StaffRole | null) =>
    update<Profile>(db, { pk: `USER#${id}`, sk: 'PROFILE' }, (p) =>
      p && { ...p, staff: role && role !== 'owner' ? { role, login: `discord:${id}`, since: 0, by: 'x' } : undefined });
  const staff = async (role: StaffRole, at = Date.now()) => {
    const id = `staff-${role}`;
    await newMember(db, id);
    if (role === 'owner') config.ownerLogins.add(`discord:${id}`);
    else await setRole(id, role);
    const token = await sessions.start(id, 'discord', undefined, undefined, { at, login: `discord:${id}` });
    const session: Session = (await sessions.verify(token))!;
    return { id, token, session, pass: (roomId?: string) => createPass({ userId: id, session: session.item.pk, roomId }) };
  };
  /** Rejects with the code when it is not let in. */
  const page = async (pass: unknown, at: { url: string } = a, origin?: string): Promise<Page> => {
    const socket = io(`${at.url}/staff`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { pass }, extraHeaders: origin ? { origin } : undefined });
    cleanups.push(() => socket.disconnect());
    const p: Page = { socket, seen: [] };
    socket.on('staff:overview', (o) => (p.overview = o));
    socket.on('staff:games', (g) => (p.games = g));
    socket.on('staff:watched', (w) => p.seen.push(w));
    socket.on('staff:over', ({ code }) => (p.over = code));
    await new Promise<void>((done, refused) => socket.once('connect', done).once('connect_error', (e) => refused(e.message)));
    return p;
  };
  const visits = async () => (await log.page({ id: 'x', role: 'owner' })).log.filter((l) => l.action === 'watch');
  return { a, b, db, sessions, log, player, staff, setRole, page, visits };
}

const openTable = async (c: Contestant, more: object = {}) =>
  (await ask<{ roomId: string }>(c.socket, 'room:join', { settings: { turnTimeoutSec: 30 }, ...more })).roomId;

/** Two people and two bots, playing on `at`. */
async function startGame(host: Contestant, guest: Contestant, more: object = {}): Promise<string> {
  const roomId = await openTable(host, more);
  await ask(guest.socket, 'room:join', { roomId });
  for (const seat of [2, 3]) await ask(host.socket, 'room:set_seat', { seat, to: 'bot' });
  expect(await ask(host.socket, 'game:start', {})).toMatchObject({ ok: true });
  return roomId;
}

function expectNoHiddenCard(rooms: RoomManager, roomId: string, seen: WatchedGame): void {
  const { state, shuffle } = rooms.rooms.get(roomId)!;
  const text = JSON.stringify(seen);
  for (const secret of [shuffle.seed, 'deckRemaining', 'initialHands', 'availableProjects']) expect(text).not.toContain(secret);
  expect(seen.match.round!.myHand).toEqual([]);
  const { floorCard, currentTrick, completedTricks } = seen.match.round!;
  const open = JSON.stringify([floorCard, currentTrick, completedTricks]);
  for (const card of Object.values(state.round!.hands).flat()) if (!open.includes(card.id)) expect(text).not.toContain(`"${card.id}"`);
}

it('shows a game of another server at every change, unseen and without a hidden card', async () => {
  const { a, b, player, staff, page, visits } = await twoServers();
  const roomId = await startGame(await player(b, 'host'), await player(b, 'guest'));
  const ctx = b.rooms.rooms.get(roomId)!;
  const before = [ctx.chat.length, ctx.spectators.size, a.rooms.counts().people];
  const admin = await staff('admin');
  const [far, near] = [await page(admin.pass(roomId), a), await page(admin.pass(roomId), b)];
  for (const p of [far, near]) {
    await vi.waitFor(() => expect(p.seen.at(-1)).toMatchObject({ match: { roomId }, meta: { isSpectator: true, spectators: [] }, game: { id: roomId } }));
    expectNoHiddenCard(b.rooms, roomId, p.seen.at(-1)!);
  }
  ctx.state.scoreUs = 77;
  b.rooms.broadcastAll(ctx);
  // Far sooner than it asks again
  for (const p of [far, near]) await vi.waitFor(() => expect(p.seen.at(-1)!.match.scoreUs).toBe(77), { timeout: 500 });
  expectNoHiddenCard(b.rooms, roomId, far.seen.at(-1)!);
  expect([ctx.chat.length, ctx.spectators.size, a.rooms.counts().people]).toEqual(before);
  expect(a.rooms.rooms.has(roomId)).toBe(false);
  // Two connections and many changes are one visit
  await vi.waitFor(async () => expect(await visits()).toMatchObject([{ by: { id: admin.id }, text: 'friends', game: far.seen[0].game.record }]));
  await sleep(50);
  expect(await visits()).toHaveLength(1);

  b.rooms.dismiss(ctx, 'x');
  for (const p of [far, near]) await vi.waitFor(() => expect(p.over).toBe('NOT_FOUND'), { timeout: 500 });
  await vi.waitFor(() => expect(far.socket.connected).toBe(false));
});

it('lists all games and counts, and sends nothing when nothing changed', async () => {
  const { a, b, player, staff, page } = await twoServers();
  const [ali, badr] = [await player(a, 'ali'), await player(b, 'badr')];
  const open = await openTable(ali);
  const secret = await openTable(badr, { isPrivate: true });
  const [mod, admin] = [await page((await staff('moderator')).pass()), await page((await staff('admin')).pass())];
  await vi.waitFor(() => expect(admin.games?.games.map((g) => g.id).sort()).toEqual([open, secret].sort()), { timeout: 5000 });
  await vi.waitFor(() => expect(admin.overview).toEqual({ people: 2, tables: 2, waiting: { ranked: 0, quick: 0 } }), { timeout: 5000 });
  await vi.waitFor(() => expect(mod.games?.games.map((g) => g.id).sort()).toEqual(['', open]));
  expect(JSON.stringify(mod.games)).not.toContain(secret);
  expect(JSON.stringify(admin.games)).not.toMatch(/-(spades|hearts|clubs|diamonds)|"(hands|round|suit|rank|seed)"/);
  let news = 0;
  admin.socket.onAny(() => (news += 1));
  await sleep(2500);
  expect(news).toBe(0);
  ali.socket.disconnect();
  await vi.waitFor(() => expect(admin.overview?.people).toBe(1), { timeout: 5000 });

  // Nobody looks any more: nothing is asked
  for (const p of [mod, admin]) p.socket.disconnect();
  await sleep(100);
  const asked = vi.spyOn(a.rooms, 'askServers');
  await sleep(2500);
  expect(asked).not.toHaveBeenCalled();
}, 20_000);

it('keeps moderators out of private tables, and says when a table does not exist', async () => {
  const { a, b, player, staff, page, visits } = await twoServers();
  const roomId = await openTable(await player(b, 'host'), { isPrivate: true });
  const moderator = await staff('moderator');
  const refused = await page(moderator.pass(roomId), a);
  await vi.waitFor(() => expect(refused.over).toBe('NOT_ALLOWED'));
  expect(refused.seen).toEqual([]);
  expect(await visits()).toEqual([]);
  const nothing = await page(moderator.pass('NOPE'), a);
  await vi.waitFor(() => expect(nothing.over).toBe('NOT_FOUND'));
  await vi.waitFor(() => expect((b.rooms.watching as unknown as { here: Map<string, unknown> }).here.size).toBe(0));
});

it('opens only with a pass made for this, by somebody who may', async () => {
  const { a, db, staff, page, setRole, sessions } = await twoServers();
  const admin = await staff('admin');
  const good = admin.pass();
  const [text, signature] = good.split('.');
  const other = Buffer.from(JSON.stringify({ ...readPass(good), userId: 'staff-owner' })).toString('base64url');
  const plain = createHmac('sha256', config.sessionSecret).update(text).digest('base64url');
  const wrong = [undefined, '', 'x', '.', text, `${other}.${signature}`, `${text}.${plain}`, `${text}.${keyedHash(text)}`, `${good}.x`, seal(good), admin.token, { good }];
  for (const pass of wrong) await expect(page(pass)).rejects.toBe('NOT_ALLOWED');
  await expect(page(good, a, 'https://evil.test')).rejects.toBeTruthy();
  // It opens nothing else
  expect(await sessions.verify(good)).toBeNull();
  const player = io(a.url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { session: good, pass: good } });
  cleanups.push(() => player.disconnect());
  expect(await new Promise((done) => player.once('connect_error', (e) => done(e.message)))).toBe('unauthorized');

  await page(good);
  const now = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: now + 61_000 });
  await expect(page(good)).rejects.toBe('NOT_ALLOWED');
  vi.useRealTimers();

  // Testers, players, an old staff sign-in, and somebody who just lost the role
  await expect(page((await staff('tester')).pass())).rejects.toBe('NOT_ALLOWED');
  await expect(page((await staff('owner', now - 13 * 3_600_000)).pass())).rejects.toBe('NOT_ALLOWED');
  const token = await newMember(db, 'nobody');
  const { item } = (await sessions.verify(token))!;
  await expect(page(createPass({ userId: 'nobody', session: item.pk }))).rejects.toBe('NOT_ALLOWED');
  await expect(page(createPass({ userId: admin.id, session: item.pk }))).rejects.toBe('NOT_ALLOWED');
  await setRole(admin.id, null);
  await expect(page(admin.pass())).rejects.toBe('NOT_ALLOWED');
});

it('hangs up when the role or the session ends, or nobody can tell any more', async () => {
  const { a, db, staff, page, setRole, sessions } = await twoServers();
  const [admin, moderator, owner] = [await staff('admin'), await staff('moderator'), await staff('owner')];
  const [first, second, third] = [await page(admin.pass()), await page(moderator.pass()), await page(owner.pass())];
  await a.live.check();
  await sleep(50);
  expect([first, second, third].map((p) => p.over)).toEqual([undefined, undefined, undefined]);
  await setRole(admin.id, null);
  await sessions.end(moderator.session);
  await a.live.check(admin.id);
  await vi.waitFor(() => expect(first.over).toBe('NOT_ALLOWED'));
  expect(second.over).toBeUndefined();
  await a.live.check();
  await vi.waitFor(() => expect(second.over).toBe('NOT_ALLOWED'));
  expect(third.socket.connected).toBe(true);

  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(db, 'get').mockRejectedValue(new Error('down'));
  await a.live.check();
  expect(third.socket.connected).toBe(true);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 41_000 });
  await a.live.check();
  await vi.waitFor(() => expect(third.over).toBe('UNAVAILABLE'));
});

it('holds the door of the dev site', async () => {
  const mayEnter = vi.fn((_headers: unknown, session: Session | null) => session?.item.viaPass === true);
  const { staff, sessions, page } = await twoServers({ mayEnter });
  const owner = await staff('owner');
  await expect(page(owner.pass())).rejects.toBe('NOT_ALLOWED');
  const token = await sessions.start(owner.id, 'discord', true, undefined, { at: Date.now(), login: `discord:${owner.id}` });
  const { item } = (await sessions.verify(token))!;
  expect((await page(createPass({ userId: owner.id, session: item.pk }))).socket.connected).toBe(true);
});

it('gives passes and restarts only to those who may, and restarts once in five minutes', async () => {
  const { db, log, sessions, staff } = await twoServers();
  const restart = vi.fn(async () => {});
  const turn = vi.fn(async () => true);
  const app = express();
  app.use(express.json(), findSession(sessions), livePassRoutes(), restartRoutes(db, log, restart), gameServerRoutes(log, turn));
  app.use('/none', restartRoutes(db, log, null));
  const server = app.listen(0, '127.0.0.1');
  cleanups.push(() => server.close());
  await new Promise((done) => server.once('listening', done));
  const post = async (path: string, token: string, body: object = {}) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method: 'POST', headers: { Cookie: `session=${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return (await res.json()) as any;
  };
  const [tester, moderator, admin] = [await staff('tester'), await staff('moderator'), await staff('admin')];
  expect(await post('/live-pass', tester.token)).toMatchObject({ code: 'NOT_ALLOWED' });
  expect(await post('/live-pass', moderator.token, { roomId: 'a b' })).toMatchObject({ code: 'INVALID' });
  const { pass } = await post('/live-pass', moderator.token, { roomId: '1234' });
  expect(readPass(pass)).toMatchObject({ userId: moderator.id, session: moderator.session.item.pk, roomId: '1234' });

  expect(await post('/restart', admin.token)).toMatchObject({ code: 'NOT_ALLOWED' });
  expect(await post('/restart', (await staff('owner', Date.now() - 20 * 60_000)).token)).toMatchObject({ code: 'FRESH_SIGN_IN' });
  const owner = await staff('owner');
  expect(await post('/none/restart', owner.token)).toMatchObject({ code: 'NOT_CONFIGURED' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  restart.mockRejectedValueOnce(new Error('AWS says no'));
  expect(await post('/restart', owner.token)).toMatchObject({ code: 'UNAVAILABLE' });
  const both = await Promise.all([post('/restart', owner.token), post('/restart', owner.token)]);
  expect(both.filter((r) => r.ok)).toHaveLength(1);
  expect(both.find((r) => !r.ok)).toMatchObject({ code: 'LIMIT', retryAt: expect.any(Number) });
  expect(restart).toHaveBeenCalledTimes(2);
  expect((await log.page({ id: 'x', role: 'owner' })).log.map((l) => l.action)).toEqual(['restart', 'restart']);

  expect(await post('/game-server', admin.token, { on: false })).toMatchObject({ code: 'NOT_ALLOWED' });
  expect(await post('/game-server', owner.token, { on: 1 })).toMatchObject({ code: 'INVALID' });
  expect(await post('/game-server', owner.token, { on: false })).toMatchObject({ ok: true, asleep: false });
  turn.mockResolvedValueOnce(false);
  expect(await post('/game-server', owner.token, { on: true })).toMatchObject({ ok: true, asleep: true });
  expect(turn.mock.calls).toEqual([[0], [1]]);
});
