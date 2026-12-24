import type { DayNumbers, MatchKind } from '@kammelhom/engine';
import { riyadhDay } from '../ranked/hours.js';
import { update, type Db, type Item } from './db.js';

const DAYS = 'DAYS';
const nothing = (day: string): DayNumbers => ({
  day, visitors: 0, newPlayers: 0, players: 0, started: {}, finished: 0, hours: {}, waits: {}, returned: 0,
});
type DayItem = Item & DayNumbers;

/** The day in Riyadh, such as 2026-12-23. */
export const dayName = (now = Date.now()): string => new Date(riyadhDay(now) * 86_400_000).toISOString().slice(0, 10);

/** How many people came and played each day. Totals only: nothing here says who. */
export class DayStats {
  constructor(private db: Db) {}

  /** Never throws: a lost count must not disturb a match. */
  async add(more: Partial<Pick<DayNumbers, 'visitors' | 'newPlayers' | 'players' | 'finished' | 'returned'>> & {
    started?: MatchKind;
    waits?: { mode: 'ranked' | 'quick'; ms: number[] };
  }, day = dayName()) {
    const key = { pk: DAYS, sk: day };
    try {
      await update<DayItem>(this.db, key, (old) => {
        // A day that was running when a number was added has none of it
        const d = { ...nothing(day), ...key, ...old };
        for (const name of ['visitors', 'newPlayers', 'players', 'finished', 'returned'] as const) d[name] += more[name] ?? 0;
        if (more.started) {
          const hour = new Date(Date.now() + 3 * 3_600_000).getUTCHours();
          d.started = { ...d.started, [more.started]: (d.started[more.started] ?? 0) + 1 };
          d.hours = { ...d.hours, [hour]: (d.hours[hour] ?? 0) + 1 };
        }
        if (more.waits) {
          const { mode, ms } = more.waits;
          const [seconds, people] = d.waits[mode] ?? [0, 0];
          const waited = Math.round(ms.reduce((a, b) => a + b, 0) / 1000);
          d.waits = { ...d.waits, [mode]: [seconds + waited, people + ms.length] };
        }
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
      return known.get(day) ?? nothing(day);
    });
  }

  /** The newest days first. Days without anyone are left out. */
  async latest(limit = 14): Promise<DayNumbers[]> {
    const { items } = await this.db.query<DayItem>(DAYS, { limit, reverse: true });
    return items.map(({ day, visitors, newPlayers, players, started, finished, hours = {}, waits = {}, returned = 0 }) => ({
      day, visitors, newPlayers, players, started, finished, hours, waits, returned,
    }));
  }
}
