import type { AddressInfo } from 'node:net';
import type { ClientMatchView } from '@kammelhom/engine';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TableStore } from '../src/store/tableStore.js';
import { ask, createClient, newSession, sleep } from './helpers.js';

vi.hoisted(() => {
  process.env.TABLE_LEASE_MS = '900';
  process.env.TABLE_RETURN_MS = '1500';
});
const { createKammelhomServer } = await import('../src/app.js');
const { MemoryTableStore } = await import('../src/store/tableStore.js');
const { createTable, loadTable, saveTable } = await import('../src/rooms/table.js');

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0).reverse()) await undo();
});

/** A server whose link to the shared store can be cut. */
async function startServer(shared: TableStore) {
  const link = { up: true };
  const store = new Proxy(shared, {
    get: (target, key: keyof TableStore) => async (...args: never[]) => {
      if (!link.up) throw new Error('store unreachable');
      return (target[key] as (...a: never[]) => unknown).apply(target, args);
    },
  });
  const server = createKammelhomServer({ tableStore: store });
  await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
  cleanups.push(() => server.close());
  return { server, link, url: `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}` };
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

/** Two people at one table on server A, in the middle of a deal. */
async function matchOnA() {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  cleanups.push(() => vi.restoreAllMocks());
  const shared = new MemoryTableStore();
  const [a, b] = [await startServer(shared), await startServer(shared)];
  const sessions = [await newSession(a.url), await newSession(a.url)];
  const room = `SHARED${cleanups.length}${Date.now()}`;
  const before = [await sitDown(a.url, sessions[0], room), await sitDown(a.url, sessions[1], room)];
  before[0].socket.emit('game:start');
  await vi.waitFor(() => expect(before[1].view?.round?.myHand.length).toBeGreaterThan(0));
  await sleep(50);
  return { a, b, sessions, room, before };
}

async function expectSameMatchOnB({ b, sessions, room, before }: Awaited<ReturnType<typeof matchOnA>>) {
  const hands = before.map(handOf);
  const after = await Promise.all(sessions.map((s) => sitDown(b.url, s, room, true)));
  for (const [i, p] of after.entries()) {
    expect(p.join).toMatchObject({ ok: true, seat: before[i].join.seat });
    await vi.waitFor(() => expect(p.view?.round).toBeTruthy());
    expect(handOf(p)).toEqual(hands[i]);
  }
  // The clock runs here too: with auto-play on, cards get played
  for (const p of after) p.socket.emit('game:toggle_auto_play');
  await vi.waitFor(() => expect(after[0].view!.round!.bids.length + after[0].view!.round!.currentTrickIndex).toBeGreaterThan(2), {
    timeout: 9000,
  });
  return after;
}

describe('tables shared between servers', () => {
  it('continues with the same cards after a server dies', { timeout: 20_000 }, async () => {
    const match = await matchOnA();
    match.a.link.up = false;
    match.a.server.io.disconnectSockets(true);
    await expectSameMatchOnB(match);
  });

  it('hands its tables over at once in a planned shutdown', { timeout: 20_000 }, async () => {
    const match = await matchOnA();
    await match.a.server.close();
    const startedAt = Date.now();
    await sitDown(match.b.url, match.sessions[0], match.room);
    expect(Date.now() - startedAt).toBeLessThan(500);
    await expectSameMatchOnB(match);
  });

  it('never lets two servers run one table', { timeout: 20_000 }, async () => {
    const match = await matchOnA();
    const { a, b, sessions, room, before } = match;
    const refused = await sitDown(b.url, sessions[0], room);
    expect(refused.join.ok).toBe(false);

    // A freezes, B takes the table, then A wakes up
    a.link.up = false;
    const [taken] = await Promise.all([sitDown(b.url, sessions[0], room), sleep(1200)]);
    expect(taken.join.ok).toBe(true);
    const gone = new Promise((done) => before[1].socket.once('disconnect', done));
    a.link.up = true;
    expect(await gone).toBe('io server disconnect');
    taken.socket.emit('chat:send', 'هلا');
    await sleep(700);
    expect(b.server.roomManager.getPublicRooms().map((r) => r.roomId)).toContain(room);
    expect(a.server.roomManager.getPublicRooms().map((r) => r.roomId)).not.toContain(room);
  });

  it('does not open a new table for someone whose match is gone', async () => {
    const { url } = await startServer(new MemoryTableStore());
    const { join } = await sitDown(url, await newSession(url), 'GONE', true);
    expect(join).toMatchObject({ ok: false, error: expect.stringContaining('انتهت') });
  });

  it('continues the same secret shuffle, and refuses a format it does not know', async () => {
    const { createMatchState } = await import('@kammelhom/engine');
    const { makeBot } = await import('../src/rooms/seats.js');
    const state = createMatchState('S', { 0: makeBot(0), 1: makeBot(1), 2: makeBot(2), 3: makeBot(3) });
    const ctx = createTable({ state, hostName: 'x', isPrivate: false, password: null });
    ctx.shuffle.rng();
    const saved = saveTable(ctx);
    expect(loadTable(saved)!.shuffle.rng()).toBe(ctx.shuffle.rng());
    expect(loadTable(saved.replace('"format":1', '"format":2'))).toBeNull();
  });
});
