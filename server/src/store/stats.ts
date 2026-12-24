import type { DayNumbers, MatchKind } from '@kammelhom/engine';
import { riyadhDay } from '../ranked/hours.js';
import { update, type Db, type Item } from './db.js';

const DAYS = 'DAYS';
type DayItem = Item & DayNumbers;

/** The day in Riyadh, such as 2026-12-23. */
export const dayName = (now = Date.now()): string => new Date(riyadhDay(now) * 86_400_000).toISOString().slice(0, 10);

/** How many people came and played each day. Totals only: nothing here says who. */
export class DayStats {
  constructor(private db: Db) {}

  /** Never throws: a lost count must not disturb a match. */
  async add(more: Partial<Pick<DayNumbers, 'visitors' | 'newPlayers' | 'players' | 'finished'>> & { started?: MatchKind }) {
    const day = dayName();
    const key = { pk: DAYS, sk: day };
    try {
      await update<DayItem>(this.db, key, (old) => {
        const d = old ?? { ...key, day, visitors: 0, newPlayers: 0, players: 0, started: {}, finished: 0 };
        for (const name of ['visitors', 'newPlayers', 'players', 'finished'] as const) d[name] += more[name] ?? 0;
        if (more.started) d.started[more.started] = (d.started[more.started] ?? 0) + 1;
        return d;
      });
    } catch (err) {
      console.error('[numbers] not counted:', (err as Error).message);
    }
  }

  /** The last days up to today, oldest first. Days without anyone are zeros. */
  async range(count: number): Promise<DayNumbers[]> {
    const known = new Map((await this.latest(count)).map((d) => [d.day, d]));
    return Array.from({ length: count }, (_, i) => {
      const day = dayName(Date.now() - (count - 1 - i) * 86_400_000);
      return known.get(day) ?? { day, visitors: 0, newPlayers: 0, players: 0, started: {}, finished: 0 };
    });
  }

  /** The newest days first. Days without anyone are left out. */
  async latest(limit = 14): Promise<DayNumbers[]> {
    const { items } = await this.db.query<DayItem>(DAYS, { limit, reverse: true });
    return items.map(({ day, visitors, newPlayers, players, started, finished }) => ({
      day, visitors, newPlayers, players, started, finished,
    }));
  }
}
