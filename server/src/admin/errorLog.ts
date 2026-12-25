import { format } from 'node:util';
import type { ServerError } from '@kammelhom/engine';
import { config } from '../config.js';
import { fingerprintOf } from '../reports/reports.js';
import { scrub } from '../reports/scrub.js';
import { inSeconds, update, type Db, type Item } from '../store/db.js';

const ERRORS = 'ERRORS';
const KEPT_MS = 14 * 86_400_000;
const SAVE_EVERY_MS = 20_000;
/** Different ones between two saves. A broken server must not fill the database. */
const MOST = 30;
type ErrorItem = Item & ServerError;

/** What the servers write to `console.error`, the same ones together, without anything that says who a player is. */
export class ErrorLog {
  private fresh = new Map<string, ServerError>();

  constructor(private db: Db) {}

  add(text: string): void {
    const clean = scrub(text).slice(0, 600);
    const id = fingerprintOf(clean);
    const known = this.fresh.get(id);
    const now = Date.now();
    if (known) Object.assign(known, { count: known.count + 1, lastAt: now });
    else if (this.fresh.size < MOST) this.fresh.set(id, { id, text: clean, count: 1, firstAt: now, lastAt: now, release: config.release });
  }

  /** Never writes an error of its own, which would come back here. */
  async save(): Promise<void> {
    const found = [...this.fresh.values()];
    this.fresh.clear();
    await Promise.all(
      found.map((e) =>
        update<ErrorItem>(this.db, { pk: ERRORS, sk: e.id }, (old) => ({
          ...{ pk: ERRORS, sk: e.id, v: old?.v, ttl: inSeconds(e.lastAt + KEPT_MS) },
          ...e,
          count: (old?.count ?? 0) + e.count,
          firstAt: old?.firstAt ?? e.firstAt,
        })).catch(() => {})
      )
    );
  }

  /** The latest first. */
  async list(): Promise<ServerError[]> {
    const { items } = await this.db.query<ErrorItem>(ERRORS, { limit: 200 });
    return items
      .filter((e) => e.lastAt > Date.now() - KEPT_MS)
      .sort((a, b) => b.lastAt - a.lastAt)
      .slice(0, 50)
      .map(({ id, text, count, firstAt, lastAt, release }) => ({ id, text, count, firstAt, lastAt, release }));
  }

  /** Looked after. It comes back if it happens again. */
  async forget(id: string): Promise<void> {
    await this.db.write({ remove: { pk: ERRORS, sk: id } });
  }
}

/** Also shows in the page what goes to the log of the server. Without `saveEveryMs` only `save` saves. */
export function watchErrors(db: Db, saveEveryMs: number | null = SAVE_EVERY_MS): { save(): Promise<void>; close(): Promise<void> } {
  const log = new ErrorLog(db);
  const write = console.error;
  console.error = (...args: unknown[]) => {
    write(...args);
    log.add(format(...args));
  };
  const timer = saveEveryMs === null ? undefined : setInterval(() => void log.save(), saveEveryMs).unref();
  return {
    save: () => log.save(),
    close: () => {
      clearInterval(timer);
      return log.save();
    },
  };
}
