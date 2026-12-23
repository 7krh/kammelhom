import type { AddressInfo } from 'node:net';
import type { ClientMatchView, QuickStatus } from '@kammelhom/engine';
import type { Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKammelhomServer, type KammelhomServerInstance } from '../src/app.js';
import { Leagues } from '../src/leagues/leagues.js';
import { joinRunning, QUICK } from '../src/ranked/quickState.js';
import { QUICK_START } from '../src/ranked/rating.js';
import { CONTEST, WAITING_ROOM } from '../src/rooms/contestRules.js';
import type { PublicRoomSummary, RoomMetaPayload } from '../src/rooms/types.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { ask, createClient, newSession, sleep } from './helpers.js';
import { finishNow, newMember } from './rankedHelpers.js';

const usual = { ...QUICK };
const usualRoom = { ...WAITING_ROOM };
let db: MemoryDb;
let server: KammelhomServerInstance;
let url: string;
let sockets: Socket[];

beforeEach(async () => {
  db = new MemoryDb();
  sockets = [];
  server = createKammelhomServer({ db });
  await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
});
afterEach(async () => {
  vi.restoreAllMocks();
  Object.assign(QUICK, usual);
  Object.assign(WAITING_ROOM, usualRoom);
  sockets.forEach((s) => s.disconnect());
  await server.close();
});

interface Player {
  socket: Socket;
  session: string;
  status: QuickStatus | null;
  ranked: unknown;
  starts: { roomId: string; seat: 0 | 1 | 2 | 3 }[];
  out: ({ error: string } | undefined)[];
  view: ClientMatchView | null;
  meta: RoomMetaPayload | null;
}

async function enter(session?: string): Promise<Player> {
  session ??= await newSession(url);
  const socket = createClient(url, session);
  sockets.push(socket);
  const p: Player = { socket, session, status: null, ranked: null, starts: [], out: [], view: null, meta: null };
  socket.on('quick:status', (s) => (p.status = s));
  socket.on('queue:status', (s) => (p.ranked = s));
  socket.on('quick:start', (s) => p.starts.push(s));
  socket.on('room:replaced', (d) => p.out.push(d));
  socket.on('game:state', (v) => (p.view = v));
  socket.on('room:meta', (m) => (p.meta = m));
  await new Promise<void>((done, fail) => socket.once('connect', done).once('connect_error', fail));
  return p;
}
const enterAll = (n: number) => Promise.all(Array.from({ length: n }, () => enter()));
const search = async (...players: Player[]) => {
  for (const p of players) expect(await ask(p.socket, 'quick:join', { playerName: 'ض 12' })).toEqual({ ok: true });
};
const playing = (...players: Player[]) =>
  vi.waitFor(() => players.forEach((p) => expect(p.view?.round?.myHand.length).toBeGreaterThan(0)), { timeout: 5000 });
const roomOf = (p: Player) => server.roomManager.rooms.get(p.starts.at(-1)!.roomId)!;
const open = (p: Player, more: object = {}) =>
  ask<{ ok: boolean; roomId: string; seat: number }>(p.socket, 'room:join', { playerName: 'x', settings: {}, ...more });

const openIn = (p: Player) => Object.values(p.view!.players).filter((s) => s.open).map((s) => s.seat);

describe('quick play', () => {
  it('fills the seats nobody took with marked computers of a named level', async () => {
    QUICK.fillMs = 300;
    const two = await enterAll(2);
    await search(...two);
    await playing(...two);
    expect(two.map((p) => p.starts[0].seat)).toEqual([0, 1]);
    const { players } = two[0].view!;
    expect([players[0].isBot, players[1].isBot]).toEqual([false, false]);
    for (const seat of [2, 3] as const) {
      expect(players[seat]).toMatchObject({ isBot: true, level: expect.any(Number), avatarUrl: expect.stringMatching(/^\/assets\/faces\//) });
    }
    expect(players[2].name).not.toBe(players[3].name);
  });

  it('seats four guests and starts, counts as a casual match, and brings a player back', async () => {
    const four = await enterAll(4);
    await search(...four.slice(0, 3));
    await vi.waitFor(() => expect(four[0].status).toMatchObject({ searching: 3 }));
    await search(four[3]);
    await playing(...four);
    expect(four.map((p) => p.starts[0].seat)).toEqual([0, 1, 2, 3]);
    expect(four[0].view!.settings).toMatchObject({ ruleMode: 'qayd', turnTimeoutSec: 15, targetScore: 152 });
    expect(four[0].view!.players[1]).toMatchObject({ name: 'ض 12', isBot: false });
    expect(four[0].meta).toMatchObject({ quick: true, hostSeat: null });
    await vi.waitFor(() => expect(four[0].status).toBeNull());
    const watcher = await enter();
    expect(await ask(watcher.socket, 'rooms:list')).toEqual([]);

    const { roomId } = four[2].starts[0];
    four[2].socket.disconnect();
    await vi.waitFor(() => expect(four[0].view!.players[2].connected).toBe(false));
    const back = await enter(four[2].session);
    expect(await ask(back.socket, 'room:join', { roomId, rejoin: true })).toMatchObject({ ok: true, seat: 2 });

    const recorded = vi.spyOn(server.roomManager.accounts, 'recordCasual');
    const ids = Object.values(roomOf(four[0]).state.players).map((p) => p.id);
    await ask(four[3].socket, 'room:leave');
    await vi.waitFor(() => expect(four[0].view!.players[3].isBot).toBe(true));
    // Leaving is a defeat, and there is no way back to the hand
    expect(recorded.mock.calls).toEqual([[ids[3], false, expect.objectContaining({ left: true })]]);
    expect(await ask(four[3].socket, 'room:join', { roomId })).toMatchObject({ spectator: true });
    finishNow(server.roomManager, roomOf(four[0]), 160, 20);
    // The partner who was left alone does not lose
    expect(recorded.mock.calls.slice(1).map((c) => [c[0], c[1]])).toEqual([[ids[0], true], [ids[2], true]]);
    await vi.waitFor(async () => {
      const [won, lost] = await Promise.all([ids[0], ids[3]].map((id) => server.roomManager.accounts.get(id)));
      expect(won!.quickSkill!.mu).toBeGreaterThan(QUICK_START.mu);
      expect(lost).toMatchObject({ stats: { played: 1, losses: 1, left: 1 } });
      expect(lost!.quickSkill!.mu).toBeLessThan(QUICK_START.mu);
    });
    expect(await ask(four[0].socket, 'game:start')).toMatchObject({ ok: false }); // never with a bot
  });

  /** One person in a match with computers, at the end of a round with this score. */
  const running = async (us: number, phase: 'round_over' | 'qayd_verdict' = 'round_over') => {
    QUICK.fillMs = 200;
    const first = await enter();
    await search(first);
    await playing(first);
    QUICK.fillMs = 60_000;
    Object.assign(roomOf(first).state, { phase, scoreUs: us, scoreThem: 20 });
    return { first, ctx: roomOf(first) };
  };

  it('sends someone who searches alone to a running match, and spares them a defeat they did not start', async () => {
    QUICK.aloneMs = 300;
    const recorded = vi.spyOn(server.roomManager.accounts, 'recordCasual');
    const { first, ctx } = await running(60, 'qayd_verdict');
    ctx.state.history.push({} as never);
    const second = await enter();
    await search(second);
    await vi.waitFor(() => expect(second.starts).toEqual([{ roomId: ctx.state.roomId, seat: expect.any(Number) }]), { timeout: 4000 });
    const { seat } = second.starts[0];
    expect(first.view!.players[seat]).toMatchObject({ isBot: false, connected: true });
    expect(seat).not.toBe(first.starts[0].seat);
    expect(server.roomManager.rooms.size).toBe(1);

    const id = ctx.state.players[seat].id;
    ctx.strength[id] = 605;
    finishNow(server.roomManager, ctx, seat % 2 ? 160 : 20, seat % 2 ? 20 : 160);
    expect(recorded.mock.calls.filter((c) => c[0] === id)).toEqual([]);

    // Leaving is still a defeat, and nobody comes back that way
    Object.assign(ctx.state, { phase: 'round_over', scoreUs: 0, scoreThem: 0 });
    await ask(second.socket, 'room:leave');
    expect(recorded.mock.calls.filter((c) => c[0] === id)).toEqual([[id, false, expect.objectContaining({ left: true })]]);
    expect(ctx.state.players[seat]).toMatchObject({ isBot: true, level: 1 });
    await search(second);
    await sleep(2500);
    expect([second.starts.length, second.status]).toEqual([1, expect.anything()]);
  });

  it('gives no seat in the middle of a round or in a match that is nearly decided', async () => {
    QUICK.aloneMs = 0;
    const { ctx } = await running(110);
    const second = await enter();
    await search(second);
    await sleep(1500);
    Object.assign(ctx.state, { phase: 'playing', scoreUs: 60 });
    await sleep(1500);
    expect(second.starts).toEqual([]);
    // Found just before the round went on: the search goes on too
    await (server.roomManager.quick as any).change((q: any) =>
      joinRunning(q, [{ roomId: ctx.state.roomId, mu: 900, closedTo: [] }], Date.now()));
    await sleep(300);
    expect([second.starts, second.status]).toEqual([[], expect.objectContaining({ searching: 1 })]);
    expect(await ask(second.socket, 'room:join', { roomId: ctx.state.roomId })).toMatchObject({ spectator: true });
  });

  it('counts closing the page as leaving after a while, but not a short lost connection', async () => {
    QUICK.fillMs = 300;
    const awayMs = CONTEST.awayMs;
    const recorded = vi.spyOn(server.roomManager.accounts, 'recordCasual');
    const alone = await enter();
    await search(alone);
    await playing(alone);
    const { roomId } = alone.starts[0];
    alone.socket.disconnect();
    await sleep(1200);
    const back = await enter(alone.session);
    expect(await ask(back.socket, 'room:join', { roomId, rejoin: true })).toMatchObject({ ok: true, seat: 0 });
    expect(recorded).not.toHaveBeenCalled();
    CONTEST.awayMs = 100;
    back.socket.disconnect();
    await vi.waitFor(() => expect(server.roomManager.rooms.has(roomId)).toBe(false), { timeout: 3000 });
    CONTEST.awayMs = awayMs;
    expect(recorded.mock.calls).toEqual([[expect.any(String), false, expect.objectContaining({ left: true })]]);
  });

  it('gives the match to the page that asked, not to another open one', async () => {
    const four = await enterAll(4);
    const idle = await enter(four[0].session);
    await sleep(1100);
    await search(...four);
    await playing(...four);
    expect([four[0].starts.length, idle.starts.length]).toEqual([1, 0]);
  });

  it('can be left, and ends when the player sits down anywhere', async () => {
    const [a, b] = await enterAll(2);
    await search(a, b);
    await vi.waitFor(() => expect([a.status, b.status]).not.toContain(null));
    expect(await ask(a.socket, 'quick:leave')).toEqual({ ok: true });
    await open(b);
    await vi.waitFor(() => expect([a.status, b.status]).toEqual([null, null]));
  });

  it('puts the others back when one leaves before the match starts', async () => {
    const five = await enterAll(5);
    const [a, b, c, d, e] = five;
    // d's page never sits down, a leaves
    const sit = server.roomManager.takeSeat.bind(server.roomManager);
    const seat = vi.spyOn(server.roomManager, 'takeSeat').mockImplementation(async (socket, ...rest) =>
      socket.id === d.socket.id ? new Promise(() => {}) : sit(socket, ...rest)
    );
    for (const p of [a, b, c, d]) {
      await search(p);
      await sleep(5);
    }
    await vi.waitFor(() => expect([a, b, c].map((p) => p.starts.length)).toEqual([1, 1, 1]), { timeout: 4000 });
    const first = a.starts[0].roomId;
    seat.mockRestore();
    await ask(a.socket, 'room:leave');
    await vi.waitFor(() => expect([b, c].map((p) => p.out)).toEqual([[{ error: expect.any(String) }], [{ error: expect.any(String) }]]));
    await vi.waitFor(() => expect(d.status).toMatchObject({ searching: 3 }));
    expect(server.roomManager.rooms.has(first)).toBe(false);
    expect(b.status!.waitingSince).toBeLessThan(c.status!.waitingSince);
    expect(a.status).toBeNull();
    await search(e);
    await playing(b, c, d, e);
    expect(b.starts.at(-1)!.seat).toBe(0); // still the longest wait
  });

  it('does not wait long for a player who vanished', async () => {
    Object.assign(QUICK, { seatMs: 500 });
    const [a, b, c, d, e] = await enterAll(5);
    vi.spyOn(server.roomManager.quick, 'lost').mockImplementation(() => {}); // as if its server had died
    await search(d);
    d.socket.disconnect();
    await search(a, b, c);
    await vi.waitFor(() => expect(a.out).toHaveLength(1), { timeout: 5000 });
    await search(e);
    await playing(a, b, c, e);
  });

  it('never holds a player together with the ranked queue', async () => {
    const m = await enter(await newMember(db, 'm'));
    expect(await ask(m.socket, 'queue:join', {})).toEqual({ ok: true });
    await search(m);
    await vi.waitFor(() => expect([m.ranked, m.status]).toEqual([null, expect.anything()]));
    expect(await ask(m.socket, 'queue:join', {})).toEqual({ ok: true });
    await vi.waitFor(() => expect([m.ranked, m.status]).toEqual([expect.anything(), null]));

    const { quick, ranked } = server.roomManager;
    for (let i = 0; i < 10; i++) {
      await Promise.all([ask(m.socket, 'quick:join', {}), ranked.joinQueue('m').then(() => quick.leave('m'))]);
      const text = JSON.stringify(await (quick as any).read());
      expect([await ranked.isQueued('m'), text.includes('"m"') || text.includes('\\"m\\"')]).not.toEqual([true, true]);
      await sleep(250);
    }
  });

  it('refuses a player with an unfinished ranked match', async () => {
    const m = await enter(await newMember(db, 'm'));
    await db.write({ put: { pk: 'USER#m', sk: 'ACTIVE', matchId: 'other' } as never });
    expect(await ask(m.socket, 'quick:join', {})).toEqual({ ok: false, code: 'IN_MATCH' });
  });

  it('cannot be opened by hand', async () => {
    expect(await open(await enter(), { roomId: 'QUICK-MINE' })).toMatchObject({ ok: false });
  });
});

describe('the room before a match', () => {
  it('has open seats that only the host fills with bots, and starts when none is left', async () => {
    const [host, friend, third] = await enterAll(3);
    const { roomId } = await open(host);
    await vi.waitFor(() => expect(host.view?.players[1]).toMatchObject({ open: true, isBot: true }));
    await vi.waitFor(() => expect(host.meta).toMatchObject({ hostSeat: 0, quick: false }));
    expect(await ask(friend.socket, 'room:join', { roomId })).toMatchObject({ seat: 1 });
    expect(await ask(host.socket, 'game:start')).toMatchObject({ ok: false, error: expect.any(String) });
    expect(await ask(friend.socket, 'room:set_seat', { seat: 2, to: 'bot' })).toMatchObject({ ok: false });
    expect(await ask(host.socket, 'room:set_seat', { seat: 0, to: 'bot' })).toMatchObject({ ok: false });
    expect(await ask(host.socket, 'room:set_seat', { seat: 2, to: 'bot' })).toEqual({ ok: true });
    const [listed] = await ask<PublicRoomSummary[]>(third.socket, 'rooms:list');
    expect(listed).toMatchObject({ playerCount: 2, openSeats: 1 });

    friend.socket.emit('room:switch_seat', 2); // a bot sits there
    friend.socket.emit('room:switch_seat', 3);
    friend.socket.emit('room:update_settings', { targetScore: 50 });
    await vi.waitFor(() => expect(friend.view!.viewerSeat).toBe(3));
    expect(friend.view!.settings.targetScore).toBe(152);
    expect(await ask(host.socket, 'room:set_seat', { seat: 1, to: 'bot' })).toEqual({ ok: true });
    expect(await ask(third.socket, 'room:join', { roomId })).toMatchObject({ ok: true, spectator: true });
    expect(await ask(friend.socket, 'game:start')).toMatchObject({ ok: false, error: expect.any(String) });
    expect(await ask(host.socket, 'game:start')).toEqual({ ok: true });
    expect(await ask(host.socket, 'room:set_seat', { seat: 1, to: 'open' })).toMatchObject({ ok: false });
  });

  it('lets the host take a player out, who is told and stays out', async () => {
    const [host, friend, other] = await enterAll(3);
    const { roomId } = await open(host);
    await ask(friend.socket, 'room:join', { roomId });
    expect(await ask(host.socket, 'room:set_seat', { seat: 1, to: 'open' })).toEqual({ ok: true });
    await vi.waitFor(() => expect(friend.out).toEqual([{ error: expect.any(String) }]));
    for (const how of [{}, { spectate: true }]) {
      expect(await ask(friend.socket, 'room:join', { roomId, ...how })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    }
    expect(await ask(other.socket, 'room:join', { roomId })).toMatchObject({ seat: 1 });
  });

  it('passes the host on, and follows the host to another seat', async () => {
    const [host, friend] = await enterAll(2);
    const { roomId } = await open(host);
    await ask(friend.socket, 'room:join', { roomId });
    host.socket.emit('room:switch_seat', 3);
    await vi.waitFor(() => expect(friend.meta!.hostSeat).toBe(3));
    await ask(host.socket, 'room:leave');
    await vi.waitFor(() => expect(friend.meta!.hostSeat).toBe(1));
    expect(friend.view!.players[3].open).toBe(true);
    await ask(host.socket, 'room:join', { roomId });
    expect(await ask(host.socket, 'room:set_seat', { seat: 2, to: 'bot' })).toMatchObject({ ok: false });
  });

  it('starts at once with bots, and nobody can start the table of someone else that way', async () => {
    const [solo, host, friend] = await enterAll(3);
    await open(solo, { soloBots: true });
    await playing(solo);
    expect(await ask(friend.socket, 'rooms:list')).toEqual([]);
    const { roomId } = await open(host);
    expect(await ask(friend.socket, 'room:join', { roomId, soloBots: true, settings: {} })).toMatchObject({ seat: 1 });
    await vi.waitFor(() => expect(friend.view!.phase).toBe('waiting'));
  });

  it('hides private tables behind a long code', async () => {
    const [host, friend] = await enterAll(2);
    const { roomId } = await open(host, { isPrivate: true });
    expect(roomId).toMatch(/^[A-Z2-9]{8}$/);
    expect(await ask(friend.socket, 'rooms:list')).toEqual([]);
    expect(await ask(friend.socket, 'room:join', { roomId: roomId.toLowerCase() })).toMatchObject({ ok: true, seat: 1 });
  });

  it.each([{ rejoin: true }, {}])('keeps the seat, the host role and the table of a host who went away (%o)', async (how) => {
    const [host, friend] = await enterAll(2);
    const { roomId } = await open(host, { password: 'x' });
    host.socket.disconnect();
    await vi.waitFor(async () => expect(await ask(friend.socket, 'rooms:list')).toEqual([]));

    expect(await ask(friend.socket, 'room:join', { roomId, password: 'x' })).toMatchObject({ seat: 1 });
    await vi.waitFor(() => expect(friend.view!.players[0]).toMatchObject({ connected: false, isBot: false }));
    await vi.waitFor(() => expect(friend.meta!.hostSeat).toBe(0));
    expect(await ask(friend.socket, 'rooms:list')).toMatchObject([{ playerCount: 2, openSeats: 2 }]);

    const back = await enter(host.session);
    expect(await ask(back.socket, 'account:sync', { displayName: 'x' })).toMatchObject({ activeRoomId: roomId });
    expect(await ask(back.socket, 'room:join', { roomId, ...how })).toMatchObject({ ok: true, seat: 0 });
    await vi.waitFor(() => expect(friend.view!.players[0].connected).toBe(true));
    expect(server.roomManager.rooms.get(roomId)!.away).toEqual({});
  });

  it('opens the seat after a while, passes the host role to someone connected, and closes an empty table', async () => {
    const [host, second, third] = await enterAll(3);
    const { roomId } = await open(host);
    for (const p of [second, third]) await ask(p.socket, 'room:join', { roomId });
    host.socket.disconnect();
    second.socket.disconnect();
    await vi.waitFor(() => expect([0, 1].map((s) => third.view!.players[s as 0].connected)).toEqual([false, false]));
    await sleep(1100);
    expect(third.meta!.hostSeat).toBe(0);
    WAITING_ROOM.keepSeatMs = 0;
    await vi.waitFor(() => expect(third.meta!.hostSeat).toBe(2), { timeout: 3000 });
    expect(openIn(third)).toEqual([0, 1, 3]);
    third.socket.disconnect();
    await vi.waitFor(() => expect(server.roomManager.rooms.has(roomId)).toBe(false), { timeout: 3000 });
  });

  it('does not start with someone away, whom the host may take out', async () => {
    const [host, friend] = await enterAll(2);
    const { roomId } = await open(host);
    await ask(friend.socket, 'room:join', { roomId });
    for (const seat of [2, 3]) await ask(host.socket, 'room:set_seat', { seat, to: 'bot' });
    friend.socket.disconnect();
    await vi.waitFor(() => expect(host.view!.players[1].connected).toBe(false));
    expect(await ask(host.socket, 'game:start')).toMatchObject({ ok: false, error: expect.stringContaining('انقطع') });
    expect(await ask(host.socket, 'room:set_seat', { seat: 1, to: 'bot' })).toEqual({ ok: true });
    expect(await ask((await enter(friend.session)).socket, 'room:join', { roomId })).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(await ask(host.socket, 'game:start')).toEqual({ ok: true });
  });

  it('frees the seat at once when the player presses leave or sits down elsewhere', async () => {
    const [host, friend, other] = await enterAll(3);
    const { roomId } = await open(host);
    for (const p of [friend, other]) await ask(p.socket, 'room:join', { roomId });
    await ask(friend.socket, 'room:leave');
    other.socket.disconnect();
    await vi.waitFor(() => expect(host.view!.players[2].connected).toBe(false));
    expect(openIn(host)).toEqual([1, 3]);
    await open(await enter(other.session));
    await vi.waitFor(() => expect(openIn(host)).toEqual([1, 2, 3]));
  });

  it('keeps the seat at a league table too', async () => {
    const host = await enter(await newMember(db, 'h'));
    const made = await new Leagues(db).create({ id: 'h', name: 'h', guest: false } as never, {
      name: 'league', startsAt: Date.now(), endsAt: Date.now() + 86_400_000 * 2, maxMembers: 8,
      rules: { ruleMode: 'qayd', turnTimeoutSec: 15, targetScore: 152 }, points: { win: 3, loss: 1, kabootBonus: 1 },
    });
    if (!made.ok) throw new Error(made.code);
    const { roomId } = await open(host, { leagueId: made.league.id });
    host.socket.disconnect();
    await sleep(60);
    const back = await enter(host.session);
    expect(await ask(back.socket, 'room:join', { roomId, rejoin: true })).toMatchObject({ ok: true, seat: 0 });
    await vi.waitFor(() => expect(back.meta!.hostSeat).toBe(0));
  });
});
