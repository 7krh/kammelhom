import type { RequestHandler } from 'express';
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

/** Limits sign-in requests per address. Generous, because Discord players can share one. */
export function limitByAddress(capacity = 60, perSecond = 5): RequestHandler {
  const buckets = new KeyedBuckets(capacity, perSecond);
  return (req, res, next) => {
    if (buckets.take(addressOf(req))) next();
    else res.status(429).json({ ok: false, code: 'LIMIT' });
  };
}
