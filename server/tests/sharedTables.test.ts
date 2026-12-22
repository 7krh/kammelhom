// First: it sets shorter times before the server reads its settings
import { sharedTablesSuite } from './sharedTablesSuite.js';
import { createMatchState } from '@kammelhom/engine';
import { expect, it } from 'vitest';
import { MemoryBus } from '../src/net/bus.js';
import { makeBot } from '../src/rooms/seats.js';
import { createTable, loadTable, saveTable } from '../src/rooms/table.js';
import { MemoryQueueStore } from '../src/store/queueStore.js';
import { MemoryTableStore } from '../src/store/tableStore.js';

sharedTablesSuite('memory', () => {
  const [tables, queue, quick, bus] = [new MemoryTableStore(), new MemoryQueueStore(), new MemoryQueueStore(), new MemoryBus()];
  return () => ({ tables, queue, quick, bus: bus.connect() });
});

it('gives a table saved before there were hosts a host and open seats', () => {
  const person = { ...makeBot(1), id: 'p', name: 'p', isBot: false };
  const state = createMatchState('S', { 0: makeBot(0), 1: person, 2: makeBot(2), 3: makeBot(3) });
  const saved = JSON.parse(saveTable(createTable({ state, hostName: 'x', isPrivate: false, password: null })));
  for (const added of ['hostId', 'removed', 'quick']) delete saved.progress[added];
  const ctx = loadTable(JSON.stringify(saved))!;
  expect(ctx).toMatchObject({ hostId: 'p', removed: [], quick: null });
  expect([0, 1, 2, 3].map((s) => Boolean(ctx.state.players[s as 0].open))).toEqual([true, false, true, true]);
});

it('continues the same secret shuffle, and refuses a format it does not know', () => {
  const state = createMatchState('S', { 0: makeBot(0), 1: makeBot(1), 2: makeBot(2), 3: makeBot(3) });
  const ctx = createTable({ state, hostName: 'x', isPrivate: false, password: null });
  ctx.shuffle.rng();
  const saved = saveTable(ctx);
  const old = JSON.parse(saved);
  for (const added of ['contestRecorded', 'starters', 'away']) delete old.progress[added];
  delete old.start.contest;
  expect(loadTable(JSON.stringify(old))).toMatchObject({ contest: null, contestRecorded: false, starters: {}, away: {} });
  expect(loadTable(saved)!.shuffle.rng()).toBe(ctx.shuffle.rng());
  expect(loadTable(saved.replace('"format":1', '"format":2'))).toBeNull();
});
