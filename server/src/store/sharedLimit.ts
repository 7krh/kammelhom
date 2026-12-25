import { keyedHash } from '../auth/crypto.js';
import { inSeconds, type Db, type Item } from './db.js';

/**
 * A limit that several doors count together. Nearly always one write: each door remembers the number it
 * saw last, and reads only when another door counted in between. `v` of the item is the count. An error
 * of the database reaches the caller, so the door stays shut.
 */
export class SharedLimit {
  private seen = new Map<string, number>();

  constructor(private db: Db, private name: string, private max: number, private windowMs: number) {}

  /** `who` is stored only as a keyed hash. */
  async take(who: string): Promise<boolean> {
    const window = Math.floor(Date.now() / this.windowMs);
    const key = { pk: `LIMIT#${this.name}#${keyedHash(who)}`, sk: `WINDOW#${window}` };
    const item: Item = { ...key, ttl: inSeconds((window + 1) * this.windowMs) + 60 };
    const mark = `${key.pk} ${key.sk}`;
    if (this.seen.size > 5000) this.seen.clear();
    for (let i = 0; i < 10; i++) {
      const count = this.seen.get(mark) ?? 0;
      if (count >= this.max) return false;
      if (await this.db.write({ put: item, expect: count || 'new' })) {
        this.seen.set(mark, count + 1);
        return true;
      }
      if (i > 0) await new Promise((ok) => setTimeout(ok, Math.random() * 10 * i));
      this.seen.set(mark, (await this.db.get(key))?.v ?? 0);
    }
    // Every lost turn was a request that did count, so the few that end here change little
    return (this.seen.get(mark) ?? 0) < this.max;
  }
}
