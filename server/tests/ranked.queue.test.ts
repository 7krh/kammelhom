import { afterEach, expect, it, vi } from 'vitest';
import type { Connection } from '../src/net/connection.js';
import { Matches, type MatchItem } from '../src/ranked/matches.js';
import { Queue } from '../src/ranked/queue.js';
import { QUEUE } from '../src/ranked/queueState.js';
import { Seasons } from '../src/ranked/seasons.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { MemoryQueueStore } from '../src/store/queueStore.js';

const ids = ['a', 'b', 'c', 'd'];
const queues: Queue[] = [];
afterEach(() => {
  queues.splice(0).forEach((q) => q.close());
  vi.restoreAllMocks();
});

/** Servers that share a queue and a database. `open` stands for making the table. */
function setup() {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const db = new MemoryDb();
  const store = new MemoryQueueStore();
  const matches = new Matches(db, new Seasons(db, 3));
  const server = (users: string[], open: (matchId: string) => Promise<boolean>) => {
    const heard: [user: string, event: string, data: any][] = [];
    const sockets = users.map((id) => ({
      id, connected: true, data: { user: { id } }, emit: (event: string, data: unknown) => heard.push([id, event, data]),
    })) as unknown as Connection[];
    const queue = new Queue(store, matches, { localPlayers: () => sockets, queueChanged: () => {}, openRankedTable: open, isPaused: () => false, countWaits: () => {} }, async () => true);
    queues.push(queue);
    const last = (event: string) => heard.filter((h) => h[1] === event);
    return { queue, last };
  };
  return { db, matches, server };
}

const joinAll = async (queue: Queue) => {
  for (const userId of ids) await queue.join({ userId, mu: 1000, sigma: 250, partners: [] });
};

it.each([
  ['before the match is stored', true],
  ['between the match and its table', false],
])('starts a match elsewhere when its server dies %s', async (_, early) => {
  const { db, matches, server } = setup();
  const dying = server(ids, () => new Promise(() => {}));
  const found = vi.spyOn(matches, 'start');
  const opened: string[] = [];
  if (early) found.mockImplementationOnce(() => new Promise(() => {}));
  await joinAll(dying.queue);
  await vi.waitFor(() => expect(found).toHaveBeenCalled(), { timeout: 4000 });
  const [matchId] = found.mock.calls[0];
  dying.queue.close();
  const other = server(ids, async (id) => opened.push(id) > 0);
  await vi.waitFor(() => expect(other.last('ranked:start')).toHaveLength(4), { timeout: 6000 });
  expect(opened).toEqual([matchId]);
  expect(await db.get<MatchItem>({ pk: `MATCH#${matchId}`, sk: 'MATCH' })).toMatchObject({ status: 'active' });
}, 10_000);

it('frees the players when no server could open their table', async () => {
  const { matches, server } = setup();
  const { startWithinMs } = QUEUE;
  QUEUE.startWithinMs = 1500;
  const { queue } = server(ids, async () => false);
  const start = vi.spyOn(matches, 'start');
  await joinAll(queue);
  await vi.waitFor(() => expect(start).toHaveBeenCalled(), { timeout: 4000 });
  const [matchId] = start.mock.calls[0];
  await vi.waitFor(async () => expect((await matches.get(matchId))!.status).toBe('void'), { timeout: 6000 });
  QUEUE.startWithinMs = startWithinMs;
}, 15_000);

it('keeps the others waiting when one of the four turns out to be in a match', async () => {
  const { db, server } = setup();
  await db.write({ put: { pk: 'USER#c', sk: 'ACTIVE', matchId: 'other' } as never });
  const { queue, last } = server(ids, async () => true);
  await joinAll(queue);
  await vi.waitFor(() => expect(last('queue:ended')).toHaveLength(1), { timeout: 4000 });
  expect(last('queue:ended')[0]).toEqual(['c', 'queue:ended', { reason: 'removed' }]);
  for (const id of ['a', 'b', 'd']) expect(await queue.has(id)).toBe(true);
  expect(last('ranked:start')).toEqual([]);
}, 10_000);
