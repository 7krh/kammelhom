import type { AddressInfo } from 'node:net';
import type { ClientMatchView } from '@kammelhom/engine';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TableStore } from '../src/store/tableStore.js';
import type { SharedLink } from '../src/store/valkey.js';
import { ask, createClient, newSession, sleep } from './helpers.js';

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
async function startServer({ tables, bus }: SharedLink) {
  const link = { up: true };
  const server = createKammelhomServer({
    shared: {
      tables: new Proxy(tables, {
        get: (target, key: keyof TableStore) => async (...args: never[]) => {
          if (!link.up) throw new Error('store unreachable');
          return (target[key] as (...a: never[]) => unknown).apply(target, args);
        },
      }),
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
  return { server, link, runs, url: `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}` };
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
    const servers = { a: await startServer(link()), b: await startServer(link()) };
    const sessions = await Promise.all(on.map(() => newSession(servers.a.url)));
    const room = newRoom();
    const players: Player[] = [];
    for (const [i, s] of on.entries()) players.push(await sitDown(servers[s].url, sessions[i], room));
    expect(players.map((p) => p.join.seat)).toEqual(on.map((_, i) => i));
    players[0].socket.emit('game:start');
    await vi.waitFor(() => {
      for (const p of players) expect(p.view?.round?.myHand.length).toBeGreaterThan(0);
    });
    await sleep(100);
    return { ...servers, sessions, room, players, hands: players.map(handOf) };
  }

  /** The clock runs: with auto-play on, bids and cards follow. */
  async function expectPlayGoesOn(players: Player[]) {
    const progress = ({ view }: Player) => view!.round!.bids.length + 10 * view!.round!.currentTrickIndex;
    const start = progress(players[0]);
    for (const p of players) p.socket.emit('game:toggle_auto_play');
    await vi.waitFor(() => expect(progress(players.at(-1)!)).toBeGreaterThan(start + 2), { timeout: 9000 });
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

    it('does not open a new table for someone whose match is gone', async () => {
      const { url } = await startServer(newLinks()());
      const { join } = await sitDown(url, await newSession(url), newRoom(), true);
      expect(join).toMatchObject({ ok: false, error: expect.stringContaining('انتهت') });
    });
  });
}
