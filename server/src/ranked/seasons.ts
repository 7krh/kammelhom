import type { NewSeason, OnlineFailure, Season } from '@kammelhom/engine';
import { update, type Db, type Item } from '../store/db.js';

/** All seasons are one item, so every change to them is checked against all the others. */
interface SeasonList extends Item {
  seasons: Season[];
}
const KEY = { pk: 'SEASONS', sk: 'ALL' };

type Answer = { ok: true; season: Season } | OnlineFailure;

export const isRunning = (s: Season, now: number): boolean => s.startsAt <= now && now < s.endsAt;

function addMonths(time: number, months: number): number {
  const date = new Date(time);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.getTime();
}

const fits = (season: Season, all: Season[]) =>
  season.endsAt > season.startsAt &&
  all.every((s) => s.id === season.id || s.endsAt <= season.startsAt || season.endsAt <= s.startsAt);

/** Official seasons. Admins plan them; without a plan the next one starts by itself. */
export class Seasons {
  constructor(private db: Db, private months: number) {}

  /** Oldest first. */
  async list(): Promise<Season[]> {
    return (await this.db.get<SeasonList>(KEY))?.seasons ?? [];
  }

  /** The running season. Null only while a planned one has not started yet. */
  async current(now = Date.now()): Promise<Season | null> {
    const find = (all: Season[]) => all.find((s) => isRunning(s, now)) ?? null;
    const all = await this.list();
    if (find(all) || all.some((s) => s.startsAt > now)) return find(all);
    await this.edit((seasons) => {
      // Another server may have been faster
      if (seasons.some((s) => s.endsAt > now)) return null;
      const id = nextId(seasons);
      const name = id === 0 ? 'الموسم التجريبي' : `الموسم ${id}`;
      return { id, name, startsAt: now, endsAt: addMonths(now, this.months), test: id === 0 };
    });
    return find(await this.list());
  }

  async create(input: NewSeason, now = Date.now()): Promise<Answer> {
    const season = await this.edit((seasons) => {
      const created: Season = { ...input, id: nextId(seasons), startsAt: Math.max(now, input.startsAt) };
      return fits(created, seasons) ? created : null;
    });
    return season ? { ok: true, season } : { ok: false, code: 'INVALID' };
  }

  async change(id: number, patch: Partial<NewSeason>, now = Date.now()): Promise<Answer> {
    if (!(await this.list()).some((s) => s.id === id)) return { ok: false, code: 'NOT_FOUND' };
    const season = await this.edit((seasons) => {
      const before = seasons.find((s) => s.id === id)!;
      const after = { ...before, ...patch };
      const datesOrKind = after.startsAt !== before.startsAt || after.test !== before.test;
      if (before.startsAt <= now && datesOrKind) return null;
      if (after.startsAt !== before.startsAt && after.startsAt < now) return null;
      if (after.endsAt !== before.endsAt && (before.endsAt <= now || after.endsAt < now)) return null;
      return fits(after, seasons) ? after : null;
    });
    return season ? { ok: true, season } : { ok: false, code: 'INVALID' };
  }

  /** Adds or replaces one season. Null when `decide` refused. */
  private async edit(decide: (seasons: Season[]) => Season | null): Promise<Season | null> {
    let season: Season | null = null;
    await update<SeasonList>(this.db, KEY, (current) => {
      const seasons = current?.seasons ?? [];
      season = decide(seasons);
      if (!season) return null;
      const others = seasons.filter((s) => s.id !== season!.id);
      return { ...KEY, seasons: [...others, season].sort((a, b) => a.startsAt - b.startsAt) };
    });
    return season;
  }
}

const nextId = (seasons: Season[]) => Math.max(-1, ...seasons.map((s) => s.id)) + 1;
