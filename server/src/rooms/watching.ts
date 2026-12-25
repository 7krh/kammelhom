import type { WatchedGame } from '@kammelhom/engine';
import type { RoomContext } from './types.js';

/** Whoever watches asks again more often than this, see `FOLLOW_MS`. */
const LEASE_MS = 15_000;
/** How often whoever watches asks for the table again. */
export const FOLLOW_MS = 5000;

/** Null: the table is gone. */
export type Watcher = (seen: WatchedGame | null) => void;

/**
 * Staff who look at a table from the admin page, connected to any server. They sit nowhere: the table
 * knows nothing of them. Every server remembers who follows a table, so whoever takes it over goes on.
 */
export class Watching {
  /** By table: the servers with a watcher, and until when. */
  private followers = new Map<string, Map<string, number>>();
  /** Watchers connected to this server, by table. */
  private here = new Map<string, Set<Watcher>>();

  constructor(
    private look: (ctx: RoomContext) => WatchedGame,
    private send: (server: string, roomId: string, seen: WatchedGame | null) => void
  ) {}

  /** `server` wants to hear of this table for a while. */
  follow(roomId: string, server: string): void {
    const now = Date.now();
    for (const [id, servers] of this.followers) {
      for (const [s, until] of servers) if (until <= now) servers.delete(s);
      if (servers.size === 0) this.followers.delete(id);
    }
    const servers = this.followers.get(roomId) ?? new Map<string, number>();
    this.followers.set(roomId, servers.set(server, now + LEASE_MS));
  }

  /** Call after every change of a table that runs here. */
  changed(ctx: RoomContext): void {
    if (this.followers.size > 0) this.tell(ctx.state.roomId, () => this.look(ctx));
  }

  gone(roomId: string): void {
    this.tell(roomId, () => null);
    this.followers.delete(roomId);
  }

  private tell(roomId: string, look: () => WatchedGame | null): void {
    const servers = [...(this.followers.get(roomId) ?? [])].filter(([, until]) => until > Date.now());
    if (servers.length === 0) return;
    const seen = look();
    for (const [server] of servers) this.send(server, roomId, seen);
  }

  /** News of a table that a watcher of this server follows. */
  show(roomId: string, seen: WatchedGame | null): void {
    for (const watcher of [...(this.here.get(roomId) ?? [])]) watcher(seen);
  }

  /** Returns how to stop. */
  watch(roomId: string, watcher: Watcher): () => void {
    const watchers = this.here.get(roomId) ?? new Set();
    this.here.set(roomId, watchers.add(watcher));
    return () => {
      watchers.delete(watcher);
      if (watchers.size === 0 && this.here.get(roomId) === watchers) this.here.delete(roomId);
    };
  }
}
