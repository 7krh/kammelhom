import { afterEach, expect, it, vi } from 'vitest';
import type { Connection } from '../src/net/connection.js';
import { Matches, type MatchItem } from '../src/ranked/matches.js';
import { Queue } from '../src/ranked/queue.js';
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
    const queue = new Queue(store, matches, { localPlayers: () => sockets, queueChanged: () => {}, openRankedTable: open }, async () => true);
    queues.push(queue);
    const last = (event: string) => heard.filter((h) => h[1] === event);
    return { queue, last };
  };
  return { db, matches, server };
}

async function acceptAll(join: Queue, answer: Queue, offers: () => any[][]) {
  for (const userId of ids) await join.join({ userId, mu: 1000, sigma: 250, partners: [] });
  await vi.waitFor(() => expect(offers().length).toBeGreaterThan(0), { timeout: 4000 });
  const { offerId } = offers()[0][2];
  for (const id of ids) expect(await answer.answer(id, offerId, true)).toBe(true);
  return offerId as string;
}

it.each([
  ['before the match is stored', true],
  ['between the match and its table', false],
])('starts an accepted match elsewhere when its server dies %s', async (_, early) => {
  const { db, matches, server } = setup();
  const dying = server([], () => new Promise(() => {}));
  const opened: string[] = [];
  const other = server(ids, async (matchId) => opened.push(matchId) > 0);
  if (early) vi.spyOn(matches, 'start').mockImplementationOnce(() => new Promise(() => {}));
  const matchId = await acceptAll(other.queue, dying.queue, () => other.last('queue:offer'));
  dying.queue.close();
  await vi.waitFor(() => expect(other.last('ranked:start')).toHaveLength(4), { timeout: 6000 });
  expect(opened).toEqual([matchId]);
  expect(await db.get<MatchItem>({ pk: `MATCH#${matchId}`, sk: 'MATCH' })).toMatchObject({ status: 'active' });
}, 10_000);

it('keeps the others waiting when one of the four turns out to be in a match', async () => {
  const { db, server } = setup();
  await db.write({ put: { pk: 'USER#c', sk: 'ACTIVE', matchId: 'other' } as never });
  const { queue, last } = server(ids, async () => true);
  await acceptAll(queue, queue, () => last('queue:offer').filter((h) => h[2]));
  await vi.waitFor(() => expect(last('queue:ended')).toHaveLength(4));
  expect(last('queue:ended').filter((h) => h[2].backInQueue).map((h) => h[0]).sort()).toEqual(['a', 'b', 'd']);
  expect(last('ranked:start')).toEqual([]);
}, 10_000);
