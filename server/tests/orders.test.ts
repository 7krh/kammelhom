import { afterEach, expect, it, vi } from 'vitest';
import { startBeat } from '../src/live/beat.js';
import { BEATS, OFFLINE_MS, orderKey, type BeatItem, type LiveOrder, type OrderItem } from '../src/live/liveSide.js';
import { startOrders, type OrderQueue } from '../src/live/orders.js';
import { LiveQueued } from '../src/live/queued.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { ask, sleep } from './helpers.js';
import { twoGameServers } from './liveHelpers.js';
import { connectAs, newMember } from './rankedHelpers.js';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0).reverse()) await undo();
  vi.restoreAllMocks();
});

/** Like SQS: a message is out of sight once taken, and comes back unless it is removed. */
class FakeQueue implements OrderQueue {
  waiting: string[] = [];
  taken = new Map<string, string>();
  removed: string[] = [];
  broken = false;
  private next = 0;

  send(order: LiveOrder | string): void {
    this.waiting.push(typeof order === 'string' ? order : JSON.stringify(order));
  }
  comeBack(): void {
    this.waiting.push(...this.taken.values());
    this.taken.clear();
  }
  async receive(stop: AbortSignal) {
    for (let i = 0; i < 200 && !stop.aborted; i++) {
      if (this.broken) throw new Error('no queue');
      if (this.waiting.length > 0) break;
      await sleep(5);
    }
    return this.waiting.splice(0, 10).map((body) => {
      const receipt = String(this.next++);
      this.taken.set(receipt, body);
      return { body, receipt };
    });
  }
  async remove(receipt: string) {
    this.removed.push(this.taken.get(receipt)!);
    this.taken.delete(receipt);
  }
}

async function twoServers() {
  const db = new MemoryDb();
  const [a, b] = await twoGameServers(db, cleanups);
  const orders = new FakeQueue();
  const changed = vi.fn(async () => {});
  const take = (rooms = a.rooms) => {
    const taker = startOrders({ queue: orders, db, rooms, live: { changed }, waitMs: 0 });
    cleanups.push(() => taker.close());
    return taker;
  };
  const answer = (id: string) => db.get<OrderItem>(orderKey(id));
  return { a, b, db, orders, changed, take, answer };
}

it('asks every server once, also when the message comes twice', async () => {
  const { a, b, db, orders, take, answer } = await twoServers();
  const host = await connectAs(b.url, await newMember(db, 'host'), 'host');
  cleanups.push(() => host.socket.disconnect());
  const { roomId } = await ask<{ roomId: string }>(host.socket, 'room:join', {});
  const asked = [vi.spyOn(a.rooms, 'answerStaff'), vi.spyOn(b.rooms, 'answerStaff')];
  take();
  take(b.rooms);
  const order: LiveOrder = { id: 'one', until: Date.now() + 4000, order: { what: 'ask', question: { what: 'say', roomId, text: 'هلا' } } };
  orders.send(order);
  orders.send(order);
  await vi.waitFor(async () => expect((await answer('one'))?.answers).toHaveLength(2));
  expect(await answer('one')).toMatchObject({ answers: expect.arrayContaining([{ said: true }, { said: false }]), silent: 0 });
  await sleep(50);
  orders.comeBack();
  await vi.waitFor(() => expect(orders.removed).toHaveLength(2));
  for (const spy of asked) expect(spy).toHaveBeenCalledTimes(1);
});

it('carries out what an account and the site changed', async () => {
  const { a, b, orders, changed, take } = await twoServers();
  const loads = [vi.spyOn(a.rooms.site, 'load'), vi.spyOn(b.rooms.site, 'load')];
  take();
  orders.send({ id: 'c', order: { what: 'changed', userId: 'u', ended: 5, kept: { from: 1, to: 2 } } });
  orders.send({ id: 's', order: { what: 'site' } });
  await vi.waitFor(() => expect(orders.removed).toHaveLength(2));
  expect(changed).toHaveBeenCalledWith('u', 5, { from: 1, to: 2 });
  await vi.waitFor(() => loads.forEach((l) => expect(l).toHaveBeenCalledTimes(1)));
});

it('drops an order nobody waits for any more', async () => {
  const { a, orders, take, answer } = await twoServers();
  const asked = vi.spyOn(a.rooms, 'answerStaff');
  take();
  orders.send({ id: 'late', until: Date.now() - 1, order: { what: 'ask', question: { what: 'health' } } });
  await vi.waitFor(() => expect(orders.removed).toHaveLength(1));
  expect(asked).not.toHaveBeenCalled();
  expect(await answer('late')).toBeNull();
});

it('leaves what failed in the queue and goes on, and a sign-out is tried again', async () => {
  const { db, orders, changed, take, answer } = await twoServers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  take();
  changed.mockRejectedValueOnce(new Error('boom'));
  for (const bad of ['{', 'null', '{"id":"x"}']) orders.send(bad);
  orders.send({ id: 'out', order: { what: 'changed', userId: 'u' } });
  // Another server took this one and crashed: whether it kicked somebody is not known
  await db.write({ put: orderKey('half') });
  orders.send({ id: 'half', until: Date.now() + 60_000, order: { what: 'ask', question: { what: 'kick', userId: 'u', by: 'x' } } });
  orders.send({ id: 'good', order: { what: 'ask', question: { what: 'health' } } });
  await vi.waitFor(async () => expect((await answer('good'))?.answers).toHaveLength(2));
  await vi.waitFor(() => expect(orders.taken.size).toBe(5));
  orders.comeBack();
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(orders.removed.map((m) => JSON.parse(m).id)).toEqual(['good', 'out']));
  expect((await answer('half'))?.answers).toBeUndefined();
});

it('survives a queue that does not answer, and stops when told', async () => {
  const { orders, take } = await twoServers();
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  orders.broken = true;
  const taker = take();
  await vi.waitFor(() => expect(errors).toHaveBeenCalled());
  const start = Date.now();
  await taker.close();
  expect(Date.now() - start).toBeLessThan(500);
});

it('gives signs of life and takes them back when it stops', async () => {
  const { a, b, db } = await twoServers();
  const readLive = (from: MemoryDb) => new LiveQueued(from, async () => {}).now();
  expect(await readLive(db)).toMatchObject({ offline: true, people: 0, tables: 0 });
  const host = await connectAs(b.url, await newMember(db, 'host'), 'host');
  cleanups.push(() => host.socket.disconnect());
  await ask(host.socket, 'room:join', {});
  const old: BeatItem = { pk: BEATS, sk: 'crashed', at: Date.now() - OFFLINE_MS - 1, people: 9, tables: 9, waiting: { ranked: 9, quick: 9 } };
  await db.write({ put: old });
  expect(await readLive(db)).toMatchObject({ offline: true, seenAt: old.at, people: 0 });
  const beats = [startBeat(db, a.rooms), startBeat(db, b.rooms)];
  await vi.waitFor(async () => expect(await readLive(db)).toMatchObject({ offline: false, people: 1, tables: 1, waiting: { ranked: 0, quick: 0 } }));
  await vi.waitFor(async () => expect((await db.query(BEATS)).items).toHaveLength(3));
  for (const beat of beats) await beat.close();
  expect((await db.query(BEATS)).items.map((i) => i.sk)).toEqual(['crashed']);
});
