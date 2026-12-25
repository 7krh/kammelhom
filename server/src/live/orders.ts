import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import type { LiveSessions } from '../auth/liveSessions.js';
import { config } from '../config.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import { inSeconds, type Db } from '../store/db.js';
import { orderKey, type LiveOrder, type OrderItem } from './liveSide.js';

/** The queue the web side writes to. A message that is not removed comes back, and after some tries goes to the dead letters. */
export interface OrderQueue {
  /** Waits a while for messages. */
  receive(stop: AbortSignal): Promise<{ body: string; receipt: string }[]>;
  remove(receipt: string): Promise<void>;
}

export function sqsQueue(url: string): OrderQueue {
  const client = new SQSClient({});
  return {
    async receive(stop) {
      const command = new ReceiveMessageCommand({ QueueUrl: url, MaxNumberOfMessages: 10, WaitTimeSeconds: 20 });
      const { Messages = [] } = await client.send(command, { abortSignal: AbortSignal.any([stop, AbortSignal.timeout(30_000)]) });
      return Messages.map((m) => ({ body: m.Body ?? '', receipt: m.ReceiptHandle! }));
    },
    async remove(receipt) {
      await client.send(new DeleteMessageCommand({ QueueUrl: url, ReceiptHandle: receipt }));
    },
  };
}

interface OrderParts {
  queue: OrderQueue;
  db: Db;
  rooms: RoomManager;
  live: Pick<LiveSessions, 'changed'>;
  /** A new server first has to hear of the others, or it would answer for itself alone. */
  waitMs?: number;
}

/** Far longer than any order is asked about. */
const KEPT_MS = 10 * 60_000;
const RETRY_MS = 5000;
/** One order that hangs must not keep the others waiting for good. */
const LONGEST_MS = 15_000;
/** DynamoDB takes at most 400 KB. */
const MOST_BYTES = 350_000;

const pause = (ms: number, stop: AbortSignal) =>
  new Promise<void>((done) => {
    const end = () => {
      clearTimeout(timer);
      stop.removeEventListener('abort', end);
      done();
    };
    const timer = setTimeout(end, ms);
    stop.addEventListener('abort', end);
    if (stop.aborted) end();
  });

function inTime(work: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error('took too long')), LONGEST_MS)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Carries out what the web side ordered, until it is closed. */
export function startOrders({ queue, db, rooms, live, waitMs = config.tableLeaseMs }: OrderParts): { close(): Promise<void> } {
  const stop = new AbortController();

  async function run({ order }: LiveOrder): Promise<Pick<OrderItem, 'answers' | 'silent'>> {
    if (order.what === 'ask') {
      const all = await rooms.askServers<unknown>(order.question);
      if (Buffer.byteLength(JSON.stringify(all.answers)) <= MOST_BYTES) return all;
      console.error(`[orders] the answers to ${order.question.what} are too long`);
      return { answers: [], silent: all.silent + all.answers.length };
    }
    if (order.what === 'changed') await live.changed(order.userId, order.ended, order.kept);
    else await rooms.reloadSite();
    return { answers: [], silent: 0 };
  }

  /** Throws when the message should come back. */
  async function handle(body: string): Promise<void> {
    const asked = JSON.parse(body) as LiveOrder;
    if (typeof asked?.id !== 'string' || !['ask', 'changed', 'site'].includes(asked.order?.what)) throw new Error('not an order');
    if (asked.until !== undefined && asked.until <= Date.now()) return;
    const key = orderKey(asked.id);
    const ttl = inSeconds(Date.now() + KEPT_MS);
    if (!(await db.write({ put: { ...key, ttl }, expect: 'new' }))) {
      if ((await db.get<OrderItem>(key))?.answers) return;
      // Whoever took it is still at it, or crashed. What is right at any time may be done twice, the rest not
      if (asked.until !== undefined) throw new Error('taken, but without an answer');
    }
    const done = await run(asked);
    if (!(await db.write({ put: { ...key, ...done, ttl } satisfies OrderItem }))) throw new Error('answer not saved');
  }

  async function take({ body, receipt }: { body: string; receipt: string }): Promise<void> {
    try {
      await inTime(handle(body));
      await queue.remove(receipt);
    } catch (err) {
      console.error('[orders] not done:', (err as Error).message);
    }
  }

  async function work(): Promise<void> {
    await pause(waitMs, stop.signal);
    while (!stop.signal.aborted) {
      try {
        await Promise.all((await queue.receive(stop.signal)).map(take));
      } catch (err) {
        if (stop.signal.aborted) return;
        console.error('[orders] the queue does not answer:', (err as Error).message);
        await pause(RETRY_MS, stop.signal);
      }
    }
  }
  const working = work();

  return {
    /** Before the tables are handed over: orders in hand are finished, and the others are left to the next server. */
    close: () => {
      stop.abort();
      return working;
    },
  };
}
