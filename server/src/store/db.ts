/**
 * Everything that must outlive a match: accounts, sessions, ratings, seasons, results.
 * One table. `pk` groups items that are read together, `sk` tells them apart. An item may also appear
 * in the single index `groups` under `gpk`/`gsk`. The memory and DynamoDB versions behave the same.
 */
export interface Key {
  pk: string;
  sk: string;
}

export interface Item extends Key {
  /** Goes up by one at every write. Set by the store. */
  v?: number;
  gpk?: string;
  gsk?: string;
  /** Unix seconds. After this the item no longer exists. */
  ttl?: number;
}

/**
 * `expect` makes a write conditional: 'new' means the item must not exist, a number means its `v` must
 * still be that. Without it the write always happens.
 */
export type Write =
  | { put: Item; expect?: 'new' | number }
  | { remove: Key; expect?: number }
  | { check: Key; expect: 'new' | number };

export interface Page<T> {
  items: T[];
  /** Give it back as `after` to read on. Opaque. */
  next?: string;
}

export interface QueryOptions {
  /** Only sort keys that start with this. */
  prefix?: string;
  limit?: number;
  reverse?: boolean;
  after?: string;
}

export interface Db {
  get<T extends Item>(key: Key): Promise<T | null>;
  query<T extends Item>(pk: string, options?: QueryOptions): Promise<Page<T>>;
  /** Items in index `groups`. It can be a moment behind. */
  queryIndex<T extends Item>(gpk: string, options?: QueryOptions): Promise<Page<T>>;
  /** All or nothing, at most 100 items. False when a condition did not hold and nothing was written. */
  write(...writes: Write[]): Promise<boolean>;
}

export const inSeconds = (ms: number): number => Math.floor(ms / 1000);
export const isLive = (item: Item, now = Date.now()): boolean => item.ttl === undefined || item.ttl > inSeconds(now);

/** Reads, changes and saves one item, again if someone else was faster. `change` returns null to stop. */
export async function update<T extends Item>(
  db: Db,
  key: Key,
  change: (current: T | null) => T | null
): Promise<T | null> {
  for (let i = 0; i < 10; i++) {
    const current = await db.get<T>(key);
    const next = change(current && structuredClone(current));
    if (!next) return null;
    if (await db.write({ put: next, expect: current ? current.v! : 'new' })) {
      return { ...next, v: (current?.v ?? 0) + 1 };
    }
    await new Promise((ok) => setTimeout(ok, Math.random() * 20 * (i + 1)));
  }
  throw new Error(`too many writers for ${key.pk} ${key.sk}`);
}
