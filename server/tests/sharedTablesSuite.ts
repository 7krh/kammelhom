import type { AddressInfo } from 'node:net';
import type { ClientMatchView } from '@kammelhom/engine';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyQueue } from '../src/ranked/queueState.js';
import { emptyQuick, QUICK } from '../src/ranked/quickState.js';
import type { Db } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import type { MatchItem } from '../src/ranked/matches.js';
import type { SharedLink } from '../src/store/valkey.js';
import { ask, createClient, newSession, sleep } from './helpers.js';
import { connectAs, finishNow, newMember, playRanked, sit, type Contestant } from './rankedHelpers.js';

vi.hoisted(() => {
  process.env.TABLE_LEASE_MS = '900';
  process.env.TABLE_RETURN_MS = '1500';
});
const { createKammelhomServer } = await import('../src/app.js');

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0).reverse()) await undo();
});

/** A server whose link to the others and to the shared store can be cut. */
async function startServer({ tables, queue, quick, bus }: SharedLink, database: Db = new MemoryDb()) {
  const link = { up: true };
  const cuttable = <T extends object>(store: T): T =>
    new Proxy(store, {
      get: (target, key) => async (...args: never[]) => {
        if (!link.up) throw new Error('store unreachable');
        return (target[key as keyof T] as (...a: never[]) => unknown).apply(target, args);
      },
    });
  const server = createKammelhomServer({
    db: cuttable(database),
    shared: {
      tables: cuttable(tables),
      queue: cuttable(queue),
      quick: cuttable(quick),
      bus: {
        listen: (id, receive) => bus.listen(id, (message) => link.up && receive(message)),
        send: (id, message) => link.up && bus.send(id, message),
        sendAll: (message) => link.up && bus.sendAll(message),
        close: () => bus.close(),
      },
    },
  });
  await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
  cleanups.push(() => server.close());
  const runs = (roomId: string) => server.roomManager.localRooms().some((r) => r.roomId === roomId);
  const seated = (roomId: string) => server.roomManager.rooms.get(roomId)?.seatBySocket.size;
  return { server, link, runs, seated, url: `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}` };
}

interface Player {
  socket: Socket;
  view: ClientMatchView | null;
  seat?: number;
  join: { ok: boolean; seat?: number; error?: string };
}

async function sitDown(url: string, session: string, roomId: string, rejoin = false): Promise<Player> {
  const socket = createClient(url, session);
  cleanups.push(() => socket.disconnect());
  const player: Player = { socket, view: null, join: { ok: false } };
  socket.on('game:state', (view: ClientMatchView) => (player.view = view));
  await new Promise<void>((done) => socket.once('connect', done));
  player.join = await ask(socket, 'room:join', { roomId, rejoin, settings: { turnTimeoutSec: 30 } });
  return player;
}

const handOf = (p: Player) => p.view!.round!.myHand.map((c) => c.id).sort();
let rooms = 0;
const newRoom = () => `SHARED-${process.pid}-${Date.now()}-${rooms++}`;

export function sharedTablesSuite(name: string, newLinks: () => () => SharedLink): void {
  /** People at one table that server A runs, in the middle of a deal. `on` says who connects where. */
  async function startMatch(on: ('a' | 'b')[]) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    cleanups.push(() => vi.restoreAllMocks());
    const link = newLinks();
    const db = new MemoryDb();
    const servers = { a: await startServer(link(), db), b: await startServer(link(), db) };
    const sessions = await Promise.all(on.map(() => newSession(servers.a.url)));
    const room = newRoom();
    const players: Player[] = [];
    for (const [i, s] of on.entries()) {
      players.push(await sitDown(servers[s].url, sessions[i], room));
      await sleep(50); // the table reaches the shared store
    }
    expect(players.map((p) => p.join.seat)).toEqual(on.map((_, i) => i));
    for (const seat of [1, 2, 3].slice(on.length - 1)) await ask(players[0].socket, 'room:set_seat', { seat, to: 'bot' });
    players[0].socket.emit('game:start');
    await vi.waitFor(() => {
      for (const p of players) expect(p.view?.round?.myHand.length).toBeGreaterThan(0);
    });
    await sleep(100);
    return { ...servers, sessions, room, players, hands: players.map(handOf) };
  }

  /** The clock runs: with auto-play on, bids and cards follow. */
  async function expectPlayGoesOn(players: Player[]) {
    const progress = ({ view }: Player) => {
      const { bids, currentTrickIndex, currentTrick } = view!.round!;
      return bids.length + 10 * currentTrickIndex + currentTrick.length;
    };
    const start = progress(players[0]);
    for (const p of players) p.socket.emit('game:toggle_auto_play');
    await vi.waitFor(() => expect(progress(players.at(-1)!)).toBeGreaterThan(start + 2), { timeout: 14_000 });
  }

  describe(`tables shared between servers (${name})`, () => {
    it('lets one server at a time own a table', async () => {
      const { tables, bus } = newLinks()();
      cleanups.push(() => bus.close());
      const room = newRoom();
      expect(await tables.take(room, 'a', 200)).toEqual({ kind: 'missing' });
      expect(await tables.renew(room, 'a', 200)).toBe('missing');
      expect(await tables.reserve(room, 'a', 200)).toBe(true);
      expect(await tables.reserve(room, 'b', 200)).toBe(false);
      expect(await tables.save(room, 'a', '{"x":"كملهم"}', 200)).toBe(true);
      expect(await tables.save(room, 'b', 'other', 200)).toBe(false);
      expect(await tables.take(room, 'b', 200)).toEqual({ kind: 'busy', owner: 'a' });
      await sleep(260);
      expect(await tables.take(room, 'b', 200)).toEqual({ kind: 'taken', table: '{"x":"كملهم"}' });
      expect(await tables.save(room, 'a', 'late', 200)).toBe(false);
      expect(await tables.renew(room, 'a', 200)).toBe('lost');
      await tables.release(room, 'b');
      expect(await tables.take(room, 'a', 200)).toMatchObject({ kind: 'taken' });
      await tables.remove(room, 'b');
      expect(await tables.renew(room, 'a', 200)).toBe('ok');
      await tables.remove(room, 'a');
      expect(await tables.take(room, 'b', 200)).toEqual({ kind: 'missing' });
    });

    it('seats friends on different servers at one table, and survives the crash of the one that runs it', { timeout: 20_000 }, async () => {
      const { a, b, players, sessions, room, hands } = await startMatch(['a', 'b', 'a', 'b']);
      expect([a.runs(room), b.runs(room)]).toEqual([true, false]);
      expect(new Set(hands.flat()).size).toBe(hands.flat().length); // everyone got only their own cards
      const said = new Promise((done) => players[0].socket.on('room:meta', (m) => m.chat.at(-1)?.text === 'هلا' && done(1)));
      expect(await ask(players[1].socket, 'chat:send', 'هلا')).toMatchObject({ ok: true });
      await said;

      a.link.up = false;
      a.server.io.disconnectSockets(true);
      const back = await Promise.all([0, 2].map((i) => sitDown(b.url, sessions[i], room, true)));
      expect(back.map((p) => p.join)).toMatchObject([{ ok: true, seat: 0 }, { ok: true, seat: 2 }]);
      expect(players[1].socket.connected && players[3].socket.connected).toBe(true); // they noticed nothing
      expect(b.runs(room)).toBe(true);
      const now = [back[0], players[1], back[1], players[3]];
      await vi.waitFor(() => expect(now.map(handOf)).toEqual(hands));
      await vi.waitFor(() => expect(b.seated(room)).toBe(4), { timeout: 5000 });
      await expectPlayGoesOn(now);
    });

    it('hands its tables over at once in a planned shutdown', { timeout: 20_000 }, async () => {
      const { a, b, players, sessions, room, hands } = await startMatch(['a', 'b']);
      await a.server.close();
      const startedAt = Date.now();
      const back = await sitDown(b.url, sessions[0], room, true);
      expect(Date.now() - startedAt).toBeLessThan(500);
      expect(back.join).toMatchObject({ ok: true, seat: 0 });
      await vi.waitFor(() => expect([back, players[1]].map(handOf)).toEqual(hands));
      await vi.waitFor(() => expect(b.seated(room)).toBe(2), { timeout: 5000 }); // the other one was moved without noticing
      await expectPlayGoesOn([back, players[1]]);
    });

    it('never lets a server that wakes up late change a table that moved', { timeout: 20_000 }, async () => {
      const { a, b, players, sessions, room } = await startMatch(['a', 'a']);
      a.link.up = false;
      const taken = await sitDown(b.url, sessions[0], room, true);
      expect(taken.join.ok).toBe(true);
      const gone = new Promise((done) => players[1].socket.once('disconnect', done));
      a.link.up = true;
      expect(await gone).toBe('io server disconnect');
      expect([a.runs(room), b.runs(room)]).toEqual([false, true]);
    });

    it('keeps one table per account across servers, and shows every table in both lobbies', { timeout: 20_000 }, async () => {
      const { a, b, players, sessions, room } = await startMatch(['a', 'b']);
      const listed = () => [a, b].map((s) => s.server.roomManager.getPublicRooms().map((r) => r.roomId));
      await vi.waitFor(() => listed().forEach((ids) => expect(ids).toContain(room)), { timeout: 3000 });
      await vi.waitFor(async () => {
        expect(await ask(players[1].socket, 'account:sync', { displayName: 'x' })).toMatchObject({ activeRoomId: room });
      }, { timeout: 3000, interval: 200 });

      // The same connection moves to a table of its own server: it must not be sent to the lobby
      const replaced = vi.fn();
      players[1].socket.on('room:replaced', replaced);
      const second = newRoom();
      expect(await ask(players[1].socket, 'room:join', { roomId: second, settings: {} })).toMatchObject({ ok: true });
      await vi.waitFor(() => expect(players[0].view!.players[1].isBot).toBe(true));
      expect(b.runs(second)).toBe(true);
      expect(replaced).not.toHaveBeenCalled();

      // Another tab takes a seat on the other server: the first one goes back to the lobby
      const tab = await sitDown(a.url, sessions[1], newRoom());
      expect(tab.join.ok).toBe(true);
      await vi.waitFor(() => expect(replaced).toHaveBeenCalledOnce());
    });

    /** Four signed-in players, two on each server, in the middle of a ranked match. */
    async function startRanked() {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      cleanups.push(() => vi.restoreAllMocks());
      const link = newLinks();
      const db = new MemoryDb();
      const first = link();
      const { version } = await first.queue.read();
      await first.queue.write(JSON.stringify(emptyQueue()), version);
      const servers = { a: await startServer(first, db), b: await startServer(link(), db) };
      const four: Contestant[] = [];
      for (const [i, id] of ['p0', 'p1', 'p2', 'p3'].entries()) {
        four.push(await connectAs(servers[i % 2 ? 'b' : 'a'].url, await newMember(db, id), id));
      }
      cleanups.push(() => four.forEach((c) => c.socket.disconnect()));
      const players = await playRanked(four);
      const { roomId, matchId } = players[0].start!;
      await vi.waitFor(() => players.forEach((p) => expect(p.view?.round?.myHand.length).toBeGreaterThan(0)));
      const ctxOn = (s: typeof servers.a) => s.server.roomManager.rooms.get(roomId);
      const urlOf = (p: Contestant) => servers[Number(p.id[1]) % 2 ? 'b' : 'a'].url;
      const [runs, other] = ctxOn(servers.a) ? [servers.a, servers.b] : [servers.b, servers.a];
      const match = () => db.get<MatchItem>({ pk: `MATCH#${matchId}`, sk: 'MATCH' });
      return { db, players, runs, other, urlOf, ctxOn, match };
    }

    it('has one ranked queue on all servers, and makes one table of it', { timeout: 30_000 }, async () => {
      const { runs, other, players, ctxOn, match } = await startRanked();
      expect(ctxOn(other)).toBeUndefined();
      expect(new Set(players.map((p) => p.start!.roomId)).size).toBe(1);
      expect(players.map((p) => p.start!.seat)).toEqual([0, 1, 2, 3]);
      const hands = players.flatMap((p) => p.view!.round!.myHand.map((c) => c.id));
      expect(new Set(hands).size).toBe(hands.length);
      expect(await match()).toMatchObject({ status: 'active', seasonId: 0 });

      finishNow(runs.server.roomManager, ctxOn(runs)!, 160, 90);
      await vi.waitFor(() => expect(players.map((p) => p.results.length)).toEqual([1, 1, 1, 1]));
      expect(players.map((p) => p.results[0].outcome)).toEqual(['win', 'loss', 'win', 'loss']);
    });

    it('goes on with a ranked match after its server dies, and records the result once', { timeout: 40_000 }, async () => {
      const { db, players, runs, other, urlOf, ctxOn, match } = await startRanked();
      const cards = (p: Contestant) => p.view!.round!.myHand.map((c) => c.id).sort();
      const hands = players.map(cards);
      runs.link.up = false;
      runs.server.io.disconnectSockets(true);
      const back = await Promise.all(
        players.map(async (p) => {
          if (urlOf(p) === other.url) return p;
          p.socket.disconnect();
          const again = await connectAs(other.url, p.session, p.id);
          cleanups.push(() => again.socket.disconnect());
          again.start = p.start;
          await sit(again);
          return again;
        })
      );
      await vi.waitFor(() => expect(ctxOn(other)).toBeDefined(), { timeout: 10_000 });
      await vi.waitFor(() => expect(back.map(cards)).toEqual(hands), { timeout: 5000 });

      finishNow(other.server.roomManager, ctxOn(other)!, 100, 155);
      await vi.waitFor(() => expect(back.every((p) => p.results.length > 0)).toBe(true), { timeout: 5000 });
      // The dead server wakes up with its old copy of the table, which it thinks somebody just won
      const old = ctxOn(runs)!;
      runs.link.up = true;
      finishNow(runs.server.roomManager, old, 170, 20);
      await sleep(1500);
      expect(await match()).toMatchObject({ status: 'finished', score: [100, 155] });
      const ratings = await Promise.all(players.map((p) => db.get({ pk: `USER#${p.id}`, sk: 'RATING#0000' })));
      expect(ratings).toMatchObject([{ games: 1, wins: 0 }, { games: 1, wins: 1 }, { games: 1, wins: 0 }, { games: 1, wins: 1 }]);
    });

    it('records a result even if the server dies before saving it and nobody comes back', { timeout: 40_000 }, async () => {
      const { db, players, runs, ctxOn, match } = await startRanked();
      const ctx = ctxOn(runs)!;
      const write = vi.spyOn(db, 'write').mockRejectedValue(new Error('database down'));
      finishNow(runs.server.roomManager, ctx, 152, 30);
      await vi.waitFor(() => expect(write).toHaveBeenCalled());
      await sleep(300); // the finished table reaches the shared store
      runs.link.up = false;
      players.forEach((p) => p.socket.disconnect());
      write.mockRestore();
      await vi.waitFor(async () => expect(await match()).toMatchObject({ status: 'finished', score: [152, 30] }), {
        timeout: 15_000,
        interval: 200,
      });
    });

    it('keeps the seat and role of a host who comes back on another server, also after a crash', { timeout: 20_000 }, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      cleanups.push(() => vi.restoreAllMocks());
      const link = newLinks();
      const db = new MemoryDb();
      const [a, b] = [await startServer(link(), db), await startServer(link(), db)];
      const session = await newSession(a.url);
      const room = newRoom();
      const host = await sitDown(a.url, session, room);
      expect(host.join.seat).toBe(0);
      host.socket.disconnect();
      await sleep(100);

      const moved = await sitDown(b.url, session, room, true); // the table still runs on a
      expect(moved.join).toMatchObject({ ok: true, seat: 0 });
      expect([a.runs(room), b.runs(room)]).toEqual([true, false]);
      moved.socket.disconnect();
      await sleep(100);
      expect(a.server.roomManager.rooms.get(room)?.state.players[0]).toMatchObject({ isBot: false, connected: false });

      a.link.up = false;
      const again = await sitDown(b.url, session, room, true);
      expect(again.join).toMatchObject({ ok: true, seat: 0 });
      expect(b.runs(room)).toBe(true);
      expect(await ask(again.socket, 'room:set_seat', { seat: 1, to: 'bot' })).toEqual({ ok: true });
    });

    /** Four guests, two on each server, who want a quick match. */
    async function startQuick() {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      cleanups.push(() => vi.restoreAllMocks());
      const link = newLinks();
      const first = link();
      const { version } = await first.quick.read();
      await first.quick.write(JSON.stringify(emptyQuick()), version);
      const db = new MemoryDb();
      const servers = { a: await startServer(first, db), b: await startServer(link(), db) };
      const players = await Promise.all(
        [0, 1, 2, 3].map(async (i) => {
          const url = servers[i % 2 ? 'b' : 'a'].url;
          const session = await newSession(url);
          return quickPlayer(url, session);
        })
      );
      return { ...servers, players };
    }

    async function quickPlayer(url: string, session: string) {
      const socket = createClient(url, session);
      cleanups.push(() => socket.disconnect());
      const p = { socket, session, url, starts: [] as { roomId: string; seat: number }[], view: null as ClientMatchView | null };
      socket.on('quick:start', (s) => p.starts.push(s));
      socket.on('game:state', (v) => (p.view = v));
      await new Promise<void>((done) => socket.once('connect', done));
      return p;
    }

    it('makes one quick match of four players on two servers, however fast they press', { timeout: 20_000 }, async () => {
      const { a, b, players } = await startQuick();
      const joins = players.flatMap((p) => [1, 2].map(() => ask(p.socket, 'quick:join', {})));
      expect(await Promise.all(joins)).toEqual(joins.map(() => ({ ok: true })));
      await vi.waitFor(() => players.forEach((p) => expect(p.view?.round?.myHand.length).toBeGreaterThan(0)), { timeout: 6000 });
      await sleep(1500);
      expect(players.map((p) => p.starts.length)).toEqual([1, 1, 1, 1]);
      const { roomId } = players[0].starts[0];
      expect(new Set(players.map((p) => p.starts[0].roomId)).size).toBe(1);
      expect(players.map((p) => p.starts[0].seat).sort()).toEqual([0, 1, 2, 3]);
      expect([a.runs(roomId), b.runs(roomId), a.seated(roomId) ?? b.seated(roomId)].filter(Boolean)).toEqual([4]);
      const people = Object.values(players[0].view!.players);
      expect(people.every((p) => !p.isBot && p.connected)).toBe(true);
    });

    it('seats a player of another server in a running quick match', { timeout: 20_000 }, async () => {
      const { a, b, players } = await startQuick();
      const [first, second] = [players.find((p) => p.url === a.url)!, players.find((p) => p.url === b.url)!];
      const usual = { ...QUICK };
      cleanups.push(() => Object.assign(QUICK, usual));
      Object.assign(QUICK, { fillMs: 200, aloneMs: 300 });
      await ask(first.socket, 'quick:join', {});
      await vi.waitFor(() => expect([first.view?.round, first.starts[0]]).toEqual([expect.anything(), expect.anything()]), { timeout: 5000 });
      QUICK.fillMs = 60_000;
      const { roomId } = first.starts[0];
      const ctx = (a.server.roomManager.rooms.get(roomId) ?? b.server.roomManager.rooms.get(roomId))!;
      ctx.state.phase = 'round_over';
      await ask(second.socket, 'quick:join', {});
      await vi.waitFor(() => expect(second.starts).toEqual([{ roomId, seat: expect.any(Number) }]), { timeout: 5000 });
      const { seat } = second.starts[0];
      expect(first.view!.players[seat as 1]).toMatchObject({ isBot: false, connected: true });
      await vi.waitFor(() => expect(second.view?.viewerSeat).toBe(seat));
    });

    it('still makes the quick match when the server that found it dies', { timeout: 30_000 }, async () => {
      const { a, b, players } = await startQuick();
      // It takes the four out of the queue, and is gone before their table exists
      const [dying, other] = [a, b];
      vi.spyOn(dying.server.roomManager, 'openQuickTable').mockImplementation(() => new Promise(() => {}));
      vi.spyOn(other.server.roomManager.quick, 'look').mockImplementation(() => {});
      for (const p of players) expect(await ask(p.socket, 'quick:join', {})).toEqual({ ok: true });
      await vi.waitFor(() => expect(dying.server.roomManager.openQuickTable).toHaveBeenCalled(), { timeout: 4000 });
      dying.link.up = false;
      dying.server.io.disconnectSockets(true);
      vi.mocked(other.server.roomManager.quick.look).mockRestore();
      const now = await Promise.all(
        players.map(async (p) => {
          if (p.url === other.url) return p;
          p.socket.disconnect();
          return quickPlayer(other.url, p.session);
        })
      );
      await vi.waitFor(() => now.forEach((p) => expect(p.view?.round?.myHand.length).toBeGreaterThan(0)), { timeout: 15_000 });
      expect(new Set(now.map((p) => p.starts.at(-1)!.roomId)).size).toBe(1);
    });

    it('does not open a new table for someone whose match is gone', async () => {
      const { url } = await startServer(newLinks()());
      const { join } = await sitDown(url, await newSession(url), newRoom(), true);
      expect(join).toMatchObject({ ok: false, error: expect.stringContaining('انتهت') });
    });
  });
}
