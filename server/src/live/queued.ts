import { randomUUID } from 'node:crypto';
import type { Send } from '../net/sqs.js';
import type { StaffQuestion } from '../rooms/staffActions.js';
import type { Db } from '../store/db.js';
import { BEATS, OFFLINE_MS, orderKey, type BeatItem, type KeptSession, type LiveNow, type LiveOrder, type LiveSide, type OrderItem } from './liveSide.js';

const GIVE_UP_MS = 4000;
const FIRST_PAUSE_MS = 60;
const LONGEST_PAUSE_MS = 400;
/** Many pages ask at once who is there. */
const FRESH_MS = 3000;

/** Still right when a server comes back later. Everything else is only for the table as staff see it now. */
const isLasting = ({ what }: StaffQuestion): boolean => what === 'kick' || what === 'told';

/** The live games as seen from a Lambda: orders go through a queue, answers and signs of life through the database. */
export class LiveQueued implements LiveSide {
  private known: { at: number; now: Promise<LiveNow> } | null = null;

  constructor(private db: Db, private send: Send<LiveOrder>, private giveUpMs = GIVE_UP_MS) {}

  async ask<T>(question: StaffQuestion): Promise<{ answers: T[]; silent: number }> {
    const endsAt = Date.now() + this.giveUpMs;
    const nobody = { answers: [], silent: 1 };
    // Without the signs of life it is better to try
    const isOffline = await this.now().then((n) => n.offline, () => false);
    const lasts = isLasting(question);
    if (isOffline && !lasts) return nobody;
    const id = randomUUID();
    if (!(await this.order({ what: 'ask', question }, id, lasts ? undefined : endsAt))) return nobody;
    // Nobody reads the answer to `told`
    if (isOffline || question.what === 'told') return nobody;
    for (let pause = FIRST_PAUSE_MS; Date.now() + pause < endsAt; pause = Math.min(pause * 1.4, LONGEST_PAUSE_MS)) {
      await new Promise((ok) => setTimeout(ok, pause));
      const item = await this.db.get<OrderItem>(orderKey(id)).catch(() => null);
      if (item?.answers) return { answers: item.answers as T[], silent: item.silent ?? 0 };
    }
    return nobody;
  }

  async changed(userId: string, ended?: number, kept?: KeptSession): Promise<void> {
    await this.order({ what: 'changed', userId, ended, kept });
  }

  async siteChanged(): Promise<void> {
    await this.order({ what: 'site' });
  }

  /** Never throws: the database already knows, and servers look there by themselves from time to time. */
  private async order(order: LiveOrder['order'], id: string = randomUUID(), until?: number): Promise<boolean> {
    try {
      await this.send({ id, until, order });
      return true;
    } catch (err) {
      console.error(`[live] order "${order.what}" not sent:`, (err as Error).message);
      return false;
    }
  }

  now(): Promise<LiveNow> {
    if (this.known && Date.now() - this.known.at < FRESH_MS) return this.known.now;
    const now = this.read();
    now.catch(() => (this.known = null));
    this.known = { at: Date.now(), now };
    return now;
  }

  private async read(): Promise<LiveNow> {
    const { items } = await this.db.query<BeatItem>(BEATS);
    const alive = items.filter((b) => b.at > Date.now() - OFFLINE_MS);
    const sum = (of: (b: BeatItem) => number) => alive.reduce((all, b) => all + of(b), 0);
    // The queues are shared, so every server counts the same people
    const most = (of: (b: BeatItem) => number) => Math.max(0, ...alive.map(of));
    return {
      offline: alive.length === 0,
      seenAt: items.length > 0 ? Math.max(...items.map((b) => b.at)) : undefined,
      people: sum((b) => b.people),
      tables: sum((b) => b.tables),
      waiting: { ranked: most((b) => b.waiting.ranked), quick: most((b) => b.waiting.quick) },
    };
  }
}
