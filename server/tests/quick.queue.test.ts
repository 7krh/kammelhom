import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  advanceQuick,
  cancelOpening,
  emptyQuick,
  joinQuick,
  joinRunning,
  leaveQuick,
  lostConnection,
  putBack,
  QUICK,
  quickStarted,
  quickStatusFor,
  type QuickState,
} from '../src/ranked/quickState.js';
import { QuickTables } from '../src/rooms/quickTables.js';
import { SharedTables } from '../src/rooms/sharedTables.js';
import type { RoomContext } from '../src/rooms/types.js';
import { MemoryTableStore } from '../src/store/tableStore.js';

const fillMs = QUICK.fillMs;
beforeEach(() => void (QUICK.fillMs = Infinity));
afterEach(() => void (QUICK.fillMs = fillMs));

const page = (userId: string, n = 1) => ({ userId, socketId: `${userId}${n}` });
const enter = (q: QuickState, now: number, ...ids: string[]) =>
  ids.forEach((id, i) => joinQuick(q, { ...page(id), playerName: '', since: now + i, seenAt: now }));
const waiting = (q: QuickState) => q.waiting.map((p) => p.userId).sort();

it('serves whoever waits longest first, and makes several tables at once', () => {
  const q = emptyQuick();
  enter(q, 1000, 'i', 'h', 'g', 'f', 'e', 'd', 'c', 'b', 'a');
  enter(q, 2000, 'i'); // pressing again keeps the place
  const made = advanceQuick(q, 2000, []);
  expect(made.map((o) => o.players.map((p) => p.userId))).toEqual([['i', 'h', 'g', 'f'], ['e', 'd', 'c', 'b']]);
  expect(waiting(q)).toEqual(['a']);
  expect(quickStatusFor(q, 'i')).toEqual({ waitingSince: 1000, searching: 9, fillMs: Infinity });
  expect(advanceQuick(q, 2000, [])).toEqual([]);
});

it('makes no table with someone whose connection is gone, but keeps their place for a while', () => {
  const q = emptyQuick();
  enter(q, 1000, 'a', 'b', 'c', 'd');
  lostConnection(q, 'a', 'a0', 1500); // an older page
  lostConnection(q, 'a', 'a1', 1500);
  const others = ['b', 'c', 'd'].map((id) => page(id));
  expect(advanceQuick(q, 1500, others)).toEqual([]);
  expect(waiting(q)).toEqual(['a', 'b', 'c', 'd']);
  const [table] = advanceQuick(structuredClone(q), 3000, [...others, page('a', 2)]);
  expect(table.players[0]).toMatchObject({ userId: 'a', socketId: 'a2', since: 1000 });
  const late = 1500 + QUICK.graceMs;
  advanceQuick(q, 8000, others);
  advanceQuick(q, 15_000, others);
  advanceQuick(q, late, others);
  expect(waiting(q)).toEqual(['b', 'c', 'd']);
});

it('lets computers fill a table when nobody else comes', () => {
  QUICK.fillMs = fillMs;
  const q = emptyQuick();
  enter(q, 1000, 'a', 'b');
  const here = ['a', 'b'].map((id) => page(id));
  expect(advanceQuick(q, 999 + fillMs, here)).toEqual([]);
  const [table] = advanceQuick(q, 1000 + fillMs, here);
  expect(table.players.map((p) => p.userId)).toEqual(['a', 'b']);
  expect(waiting(q)).toEqual([]);
  // Not everyone waits the whole time
  joinQuick(q, { ...page('c'), playerName: '', since: 1000, seenAt: 1000, patience: 1 / 3 });
  expect(quickStatusFor(q, 'c')).toMatchObject({ fillMs: 5000 });
  expect(advanceQuick(q, 5999, [page('c')])).toEqual([]);
  expect(advanceQuick(q, 6000, [page('c')])).toHaveLength(1);
});

it('gives a late player everyone who waits, before any computer', () => {
  QUICK.fillMs = fillMs;
  const q = emptyQuick();
  enter(q, 1000, 'a');
  enter(q, 900 + fillMs, 'b', 'c');
  q.waiting[1].skill = { mu: 2500, sigma: 90 };
  const [table, ...more] = advanceQuick(q, 1000 + fillMs, [page('a')]);
  expect([table.players.map((p) => p.userId).sort(), more]).toEqual([['a', 'b', 'c'], []]);
});

it('sends one who searches alone to the running match of the nearest strength', () => {
  QUICK.fillMs = fillMs;
  const tables = [
    { roomId: 'left', mu: 900, closedTo: ['a'] },
    { roomId: 'near', mu: 1000, closedTo: [] },
    { roomId: 'nearer', mu: 850, closedTo: [] },
    { roomId: 'far', mu: 1900, closedTo: [] },
  ];
  const q = emptyQuick();
  enter(q, 1000, 'a');
  joinRunning(q, tables, 999 + QUICK.aloneMs);
  joinRunning(q, tables.slice(3), 1000 + QUICK.aloneMs);
  expect(waiting(q)).toEqual(['a']);
  const two = structuredClone(q);
  enter(two, 1500, 'b');
  joinRunning(two, tables, 4000); // they get a table together
  expect(waiting(two)).toEqual(['a', 'b']);
  joinRunning(q, tables, 1000 + QUICK.aloneMs);
  expect([waiting(q), q.starts.map((s) => [s.roomId, s.player.userId])]).toEqual([[], [['nearer', 'a']]]);
  putBack(q, 'nearer', ['a'], [], 5000);
  expect(q.waiting).toMatchObject([{ userId: 'a', since: 1000 }]);
});

it('puts players of the same strength together, in even teams, and widens the search with time', () => {
  QUICK.fillMs = fillMs;
  const q = emptyQuick();
  enter(q, 1000, 'a', 'b', 'c', 'd', 'e');
  const mu = { a: 900, b: 1700, c: 1000, d: 1100, e: 800 } as Record<string, number>;
  for (const p of q.waiting) p.skill = { mu: mu[p.userId], sigma: 100 };
  const [table] = advanceQuick(q, 1100, []);
  const ids = table.players.map((p) => p.userId);
  expect([...ids].sort()).toEqual(['a', 'c', 'd', 'e']);
  expect(mu[ids[0]] + mu[ids[2]]).toBe(mu[ids[1]] + mu[ids[3]]);
  expect(advanceQuick(q, 1200, [])).toEqual([]);

  const far = emptyQuick();
  enter(far, 1000, 'a', 'b', 'c', 'd');
  for (const p of far.waiting) p.skill = { mu: p.userId === 'a' ? 1500 : 900, sigma: 100 };
  const here = ['a', 'b', 'c', 'd'].map((id) => page(id));
  expect(advanceQuick(far, 2000, here)).toEqual([]);
  expect(advanceQuick(far, 12_000, here)).toHaveLength(1);
});

it('gives a table up when someone leaves while it is made, or no server can make it', () => {
  for (const [end, left] of [
    [(q: QuickState) => leaveQuick(q, 'b'), ['a', 'c', 'd']],
    [(q: QuickState) => cancelOpening(q, q.opening[0].roomId, ['a']), ['b', 'c', 'd']],
  ] as const) {
    const q = emptyQuick();
    enter(q, 1000, 'a', 'b', 'c', 'd');
    const [{ roomId }] = advanceQuick(q, 1000, []);
    end(q);
    expect(waiting(q)).toEqual(left);
    expect(quickStarted(q, roomId, 1100)).toBe(false);
  }
  const q = emptyQuick();
  enter(q, 1000, 'a', 'b', 'c', 'd');
  const here = ['a', 'b', 'c', 'd'].map((id) => page(id));
  const [first] = advanceQuick(q, 1000, here);
  const [second] = advanceQuick(q, 1001 + QUICK.openWithinMs, here);
  expect(second.roomId).not.toBe(first.roomId);
  expect(second.players.map((p) => p.since)).toEqual([1000, 1001, 1002, 1003]);
});

it('puts players back once, with their old waiting time', () => {
  const q = emptyQuick();
  enter(q, 1000, 'a', 'b', 'c', 'd');
  const [{ roomId }] = advanceQuick(q, 1000, []);
  expect([quickStarted(q, roomId, 2000), quickStarted(q, roomId, 2000)]).toEqual([true, true]);
  expect(q.starts).toHaveLength(4);
  putBack(q, roomId, ['a', 'b'], ['c'], 3000); // d left
  expect(q.waiting.map((p) => [p.userId, p.since, p.seenAt])).toEqual([
    ['a', 1000, 3000],
    ['b', 1001, 3000],
    ['c', 1002, 3000 - QUICK.presentMs],
  ]);
  leaveQuick(q, 'a');
  putBack(q, roomId, ['a', 'b'], ['c'], 3000);
  expect(waiting(q)).toEqual(['b', 'c']);
});

it('gives nobody back from a table that moved to another server', async () => {
  const store = new MemoryTableStore();
  const ends: (() => void)[] = [];
  const serverWith = (name: string) => {
    const rooms = new Map<string, RoomContext>();
    const tables = new SharedTables(store, name, 200, () => {});
    const host = {
      rooms,
      play: { rankedHours: null, turnSec: 15, fillSec: 15 },
      addRoom: (ctx: RoomContext) => rooms.set(ctx.state.roomId, ctx),
      adopt: (ctx: RoomContext) => rooms.set(ctx.state.roomId, ctx),
      dismiss: vi.fn(),
    };
    const quick = { putBack: vi.fn(async () => {}) };
    const quickTables = new QuickTables(host as never, tables, quick as never);
    ends.push(() => quickTables.close(), () => void tables.handOver());
    return { rooms, tables, host, quick, quickTables };
  };
  const [frozen, other] = [serverWith('frozen'), serverWith('other')];
  expect(await frozen.quickTables.open('QUICK-1', ['a', 'b', 'c', 'd'])).toBe(true);
  expect(await other.quickTables.open('QUICK-1', ['a', 'b', 'c', 'd'])).toBe(false);
  await store.release('QUICK-1', 'frozen');
  expect(await other.quickTables.open('QUICK-1', ['a', 'b', 'c', 'd'])).toBe(true);
  await frozen.quickTables.giveUp(frozen.rooms.get('QUICK-1')!);
  expect(frozen.quick.putBack).not.toHaveBeenCalled();
  await other.quickTables.giveUp(other.rooms.get('QUICK-1')!);
  expect(other.quick.putBack).toHaveBeenCalledWith('QUICK-1', [], ['a', 'b', 'c', 'd']);
  ends.forEach((end) => end());
});
