import { keyedHash } from '../auth/crypto.js';
import { inSeconds, update, type Db, type Item } from './db.js';

interface Counter extends Item {
  count: number;
  endsAt: number;
}

/**
 * Counts one more use of `name` by `who` and allows `max` in each window, on all servers together.
 * Returns when to try again, or null if it is allowed. `who` is stored only as a keyed hash.
 */
export async function overLimit(db: Db, name: string, who: string, max: number, windowMs: number): Promise<number | null> {
  const key = { pk: `LIMIT#${name}#${keyedHash(who)}`, sk: 'COUNT' };
  const now = Date.now();
  let retryAt: number | null = null;
  await update<Counter>(db, key, (current) => {
    const counter = current && current.endsAt > now ? current : { ...key, count: 0, endsAt: now + windowMs };
    retryAt = counter.count >= max ? counter.endsAt : null;
    return retryAt ? null : { ...counter, count: counter.count + 1, ttl: inSeconds(counter.endsAt) + 1 };
  });
  return retryAt;
}
