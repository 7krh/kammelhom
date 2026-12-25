import type { RequestHandler } from 'express';
import type { Db } from '../store/db.js';
import { SharedLimit } from '../store/sharedLimit.js';
import { addressOf } from './address.js';

/** Allows short bursts up to `capacity`, then `perSecond` on average. */
export class TokenBucket {
  private tokens: number;
  private last = Date.now();

  constructor(private capacity: number, private perSecond: number) {
    this.tokens = capacity;
  }

  take(now = Date.now()): boolean {
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  get idle(): boolean {
    return (Date.now() - this.last) / 1000 > this.capacity / this.perSecond;
  }
}

/** One bucket per key (an account, an address…); full buckets are forgotten. */
export class KeyedBuckets {
  private buckets = new Map<string, TokenBucket>();

  constructor(private capacity: number, private perSecond: number) {
    setInterval(() => {
      for (const [key, bucket] of this.buckets) if (bucket.idle) this.buckets.delete(key);
    }, 60_000).unref();
  }

  take(key: string): boolean {
    let bucket = this.buckets.get(key);
    if (!bucket) this.buckets.set(key, (bucket = new TokenBucket(this.capacity, this.perSecond)));
    return bucket.take();
  }
}

let sharedDb: Db | null = null;
/** On Lambda, where every copy counts for itself: from now on new limits also count together, in the database. */
export const shareLimits = (db: Db | null): void => void (sharedDb = db);

/** A limit of the API. Fails when it should count together and cannot. */
export function createLimit(name: string, capacity: number, perSecond: number): (key: string) => Promise<boolean> {
  const buckets = new KeyedBuckets(capacity, perSecond);
  // As many as one bucket lets through in the time it takes to fill up
  const shared = sharedDb && new SharedLimit(sharedDb, name, capacity * 2, (capacity / perSecond) * 1000);
  return async (key) => buckets.take(key) && (shared === null || shared.take(key));
}

/** Limits requests per address. Generous, because Discord players can share one. */
export function limitByAddress(name: string, capacity = 60, perSecond = 5): RequestHandler {
  const take = createLimit(`web-${name}`, capacity, perSecond);
  return (req, res, next) => {
    take(addressOf(req)).then(
      (isFine) => (isFine ? next() : res.status(429).json({ ok: false, code: 'LIMIT' })),
      (err: Error) => {
        console.error('[limit] could not count:', err.message);
        res.status(503).json({ ok: false, code: 'UNAVAILABLE' });
      }
    );
  };
}
