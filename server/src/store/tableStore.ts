export type TakeResult = { kind: 'taken'; table: string } | { kind: 'busy'; owner: string } | { kind: 'missing' };

/**
 * Where live tables are kept so another server can continue them.
 *
 * Each table has one owner, the only server that may change it. Ownership is a lease: a server that
 * stops renewing it (a crash) loses the table to the next one that asks. Every call is one atomic step.
 */
export interface TableStore {
  /** Keeps a new room code for `owner`. False if the code is in use. */
  reserve(roomId: string, owner: string, leaseMs: number): Promise<boolean>;
  /** Becomes the owner, unless another server still is. */
  take(roomId: string, owner: string, leaseMs: number): Promise<TakeResult>;
  /** Saves and renews the lease. False if another server took the table. */
  save(roomId: string, owner: string, table: string, leaseMs: number): Promise<boolean>;
  /** Renews the lease only. */
  renew(roomId: string, owner: string, leaseMs: number): Promise<'ok' | 'missing' | 'lost'>;
  /** Lets another server take the table at once. */
  release(roomId: string, owner: string): Promise<void>;
  remove(roomId: string, owner: string): Promise<void>;
}

interface Entry {
  owner: string;
  leaseUntil: number;
  table: string | null;
  keepUntil: number;
}

/** How long a table without an owner waits for somebody to come back to it. */
export const KEEP_MS = 10 * 60_000;

/** For one server, and for tests where several servers share it. A restart loses it. */
export class MemoryTableStore implements TableStore {
  private entries = new Map<string, Entry>();

  private find(roomId: string): Entry | undefined {
    const entry = this.entries.get(roomId);
    if (!entry || entry.keepUntil > Date.now()) return entry;
    this.entries.delete(roomId);
    return undefined;
  }

  async reserve(roomId: string, owner: string, leaseMs: number): Promise<boolean> {
    for (const id of [...this.entries.keys()]) this.find(id); // forget the expired ones
    if (this.entries.has(roomId)) return false;
    const until = Date.now() + leaseMs;
    this.entries.set(roomId, { owner, leaseUntil: until, table: null, keepUntil: until });
    return true;
  }

  async take(roomId: string, owner: string, leaseMs: number): Promise<TakeResult> {
    const entry = this.find(roomId);
    if (!entry) return { kind: 'missing' };
    if (entry.owner !== owner && entry.leaseUntil > Date.now()) return { kind: 'busy', owner: entry.owner };
    if (entry.table === null) return { kind: 'missing' };
    entry.owner = owner;
    entry.leaseUntil = Date.now() + leaseMs;
    entry.keepUntil = Date.now() + KEEP_MS;
    return { kind: 'taken', table: entry.table };
  }

  async save(roomId: string, owner: string, table: string, leaseMs: number): Promise<boolean> {
    const entry = this.find(roomId);
    if (entry && entry.owner !== owner) return false;
    const now = Date.now();
    this.entries.set(roomId, { owner, leaseUntil: now + leaseMs, table, keepUntil: now + KEEP_MS });
    return true;
  }

  async renew(roomId: string, owner: string, leaseMs: number): Promise<'ok' | 'missing' | 'lost'> {
    const entry = this.find(roomId);
    if (!entry) return 'missing';
    if (entry.owner !== owner) return 'lost';
    entry.leaseUntil = Date.now() + leaseMs;
    entry.keepUntil = Date.now() + KEEP_MS;
    return 'ok';
  }

  async release(roomId: string, owner: string): Promise<void> {
    const entry = this.find(roomId);
    // The name stays, so a slow save from an even older owner is still refused
    if (entry?.owner === owner) entry.leaseUntil = 0;
  }

  async remove(roomId: string, owner: string): Promise<void> {
    if (this.find(roomId)?.owner === owner) this.entries.delete(roomId);
  }
}
