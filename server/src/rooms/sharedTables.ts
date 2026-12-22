import type { TableStore } from '../store/tableStore.js';
import { loadTable, saveTable } from './table.js';
import type { RoomContext } from './types.js';

interface Tracked {
  ctx: RoomContext;
  dirty: boolean;
}

/** Keeps the tables this server runs saved in the shared store, and renews its ownership of them. */
export class SharedTables {
  private tracked = new Map<string, Tracked>();
  /** Store calls for one room run in order, so an old save can never land after a newer step. */
  private queues = new Map<string, Promise<unknown>>();
  private closed = false;
  private heartbeat: NodeJS.Timeout;

  constructor(
    private store: TableStore,
    private owner: string,
    private leaseMs: number,
    private onLost: (ctx: RoomContext) => void
  ) {
    this.heartbeat = setInterval(() => this.renewAll(), leaseMs / 3).unref();
  }

  private inOrder<T>(roomId: string, run: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(roomId) ?? Promise.resolve()).then(run);
    const settled: Promise<unknown> = result
      .catch(() => {})
      .then(() => {
        if (this.queues.get(roomId) === settled) this.queues.delete(roomId);
      });
    this.queues.set(roomId, settled);
    return result;
  }

  /** Runs a store call nobody waits for. A failure is tried again by the heartbeat. */
  private inBackground(roomId: string, run: () => Promise<unknown>): void {
    this.inOrder(roomId, run).catch((err) => console.error('[tables] store call failed', err));
  }

  /** Call after any change. Changes made in the same moment are saved once. */
  changed(ctx: RoomContext): void {
    if (this.closed) return;
    const { roomId } = ctx.state;
    let entry = this.tracked.get(roomId);
    if (entry?.ctx !== ctx) this.tracked.set(roomId, (entry = { ctx, dirty: false }));
    if (entry.dirty) return;
    entry.dirty = true;
    setImmediate(() => this.inBackground(roomId, () => this.save(roomId, entry)));
  }

  /** A new table, saved before anyone hears of it. */
  async open(ctx: RoomContext): Promise<void> {
    const { roomId } = ctx.state;
    const entry = { ctx, dirty: true };
    this.tracked.set(roomId, entry);
    await this.inOrder(roomId, () => this.save(roomId, entry));
  }

  private async save(roomId: string, entry: Tracked): Promise<void> {
    if (!entry.dirty || this.tracked.get(roomId) !== entry) return;
    entry.dirty = false;
    try {
      if (!(await this.store.save(roomId, this.owner, saveTable(entry.ctx), this.leaseMs))) {
        this.lose(roomId, entry);
      }
    } catch (err) {
      entry.dirty = true;
      throw err;
    }
  }

  private renewAll(): void {
    for (const [roomId, entry] of this.tracked) {
      this.inBackground(roomId, async () => {
        if (this.tracked.get(roomId) !== entry) return;
        if (!entry.dirty) {
          const lease = await this.store.renew(roomId, this.owner, this.leaseMs);
          if (lease === 'lost') return this.lose(roomId, entry);
          if (lease === 'missing') entry.dirty = true; // the store was emptied, but the match goes on
        }
        await this.save(roomId, entry);
      });
    }
  }

  private lose(roomId: string, entry: Tracked): void {
    if (this.tracked.get(roomId) !== entry) return;
    this.tracked.delete(roomId);
    this.onLost(entry.ctx);
  }

  reserve(roomId: string): Promise<boolean> {
    return this.inOrder(roomId, () => this.store.reserve(roomId, this.owner, this.leaseMs));
  }

  /** Asks the store whether this server still runs the table. */
  async isMine(roomId: string): Promise<boolean> {
    return (await this.inOrder(roomId, () => this.store.renew(roomId, this.owner, this.leaseMs))) !== 'lost';
  }

  /** Takes over a table whose server is gone. */
  async take(roomId: string): Promise<RoomContext | { busy: string } | 'missing'> {
    const found = await this.inOrder(roomId, () => this.store.take(roomId, this.owner, this.leaseMs));
    if (found.kind === 'missing') return 'missing';
    if (found.kind === 'busy') return { busy: found.owner };
    const ctx = loadTable(found.table);
    if (ctx) return ctx;
    this.remove(roomId);
    return 'missing';
  }

  remove(roomId: string): void {
    this.tracked.delete(roomId);
    if (this.closed) return;
    this.inBackground(roomId, () => this.store.remove(roomId, this.owner));
  }

  /** A planned shutdown: saves every table and lets other servers take them at once. */
  async handOver(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.heartbeat);
    await Promise.allSettled(
      [...this.tracked].map(([roomId, entry]) =>
        this.inOrder(roomId, async () => {
          entry.dirty = true;
          await this.save(roomId, entry);
          await this.store.release(roomId, this.owner);
        })
      )
    );
    this.tracked.clear();
  }
}
