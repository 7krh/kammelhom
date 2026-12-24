import type { OnlineFailure, PlayMode, PlaySettings } from '@kammelhom/engine';
import { isBanned, userOf } from '../auth/sessions.js';
import type { Connection } from '../net/connection.js';
import type { JoinResult } from '../rooms/cluster.js';
import type { QueueStore } from '../store/queueStore.js';
import {
  advanceQuick,
  cancelOpening,
  emptyQuick,
  endQuickSearch,
  isQuickIdle,
  joinQuick,
  joinRunning,
  leaveQuick,
  lostConnection,
  movedTo,
  putBack,
  quickStarted,
  quickStatusFor,
  searchingIn,
  skillOf,
  type Opening,
  type OpenTable,
  type QuickStart,
  type QuickState,
} from './quickState.js';
import { patience } from './queueState.js';
import type { Ranked } from './ranked.js';
import type { Skill } from './rating.js';
import { SharedQueue } from './sharedQueue.js';

/** What quick play needs from the server it runs in. */
export interface QuickHost {
  /** Players connected to this server itself. */
  localPlayers(): Connection[];
  queueChanged(): void;
  /** Makes the table. Safe to repeat. False means: not yet, try again. */
  openQuickTable(roomId: string, userIds: string[], skills: Skill[]): Promise<boolean>;
  quickSkill(userId: string): Promise<Skill | undefined>;
  dropQuickTable(roomId: string): void;
  isAt(socket: Connection, roomId: string): boolean;
  readonly play: PlaySettings;
  countWaits(mode: 'ranked' | 'quick', ms: number[]): void;
  /** No new matches between people. */
  isPaused(mode: PlayMode): boolean;
  tellUser(userId: string, event: string, data: unknown): void;
  /** Sits down on the seat kept for this player. */
  takeSeat(socket: Connection, roomId: string, playerName: string): Promise<JoinResult>;
}

/** The server that found four players makes their table. After this long any other one may. */
const OPEN_ALONE_MS = 3000;

/** This server's end of quick play. */
export class Quick extends SharedQueue<QuickState> {
  /** Connections the queue knows about. A new one takes over the place of its player. */
  private known = new WeakSet<Connection>();
  private told = new WeakMap<Connection, { status: string; starts: Set<string> }>();
  private busy = new Set<string>();
  private seating = new WeakSet<Connection>();

  constructor(
    store: QueueStore,
    private ranked: Ranked,
    private host: QuickHost
  ) {
    super('quick', store, emptyQuick, host);
  }

  async join(socket: Connection, playerName: string): Promise<{ ok: true } | OnlineFailure> {
    const user = userOf(socket);
    const { id: userId } = user;
    if (isBanned(user)) return { ok: false, code: 'BANNED', retryAt: user.bannedUntil };
    if (await this.ranked.matches.activeMatch(userId)) return { ok: false, code: 'IN_MATCH' };
    if (!(await this.ranked.stopWaiting(userId))) return { ok: false, code: 'IN_MATCH' };
    // Without the database they still find a table, only not one of their strength
    const skill = await this.host.quickSkill(userId).catch(() => undefined);
    if (!socket.connected) return { ok: false, code: 'ENDED' };
    const now = Date.now();
    this.known.add(socket);
    await this.change((q) => {
      // Pressed twice, and the first one already led to a table
      if (q.starts.some((s) => s.player.socketId === socket.id && this.isOnTheWay(socket, s))) return;
      joinQuick(q, { userId, playerName, since: now, seenAt: now, socketId: socket.id, skill, patience: patience(this.host.play.fillSec) });
    });
    // Joined ranked on another page at the same moment. Ranked does the reverse, so one of the two sees it
    if (await this.ranked.isQueued(userId)) {
      await this.leave(userId);
      return { ok: false, code: 'IN_MATCH' };
    }
    this.look();
    return { ok: true };
  }

  private isOnTheWay(socket: Connection, start: QuickStart): boolean {
    const isTold = this.told.get(socket)?.starts.has(start.id);
    return !isTold || this.seating.has(socket) || this.host.isAt(socket, start.roomId);
  }

  async size(): Promise<number> {
    return searchingIn((await this.read()).q);
  }

  async leave(userId: string): Promise<void> {
    await this.change((q) => leaveQuick(q, userId));
  }

  /** A connection of this server closed. */
  lost(socket: Connection): void {
    if ((this.told.get(socket)?.status ?? 'null') === 'null') return;
    this.change((q) => lostConnection(q, userOf(socket).id, socket.id, Date.now())).catch((err: Error) =>
      console.error('[quick]', err.message)
    );
  }

  async putBack(roomId: string, present: string[], absent: string[]): Promise<void> {
    await this.change((q) => putBack(q, roomId, present, absent, Date.now()));
    this.look();
  }

  /** Matches of this server with a seat for one more player. */
  async offerSeats(tables: OpenTable[]): Promise<void> {
    const waited = await this.change((q) => joinRunning(q, tables, Date.now()));
    if (waited !== null) this.host.countWaits('quick', [waited]);
  }

  /** The strength of a player this table was found for, or null for anyone else. */
  async invited(userId: string, roomId: string): Promise<Skill | null> {
    const start = (await this.read()).q.starts.find((s) => s.roomId === roomId && s.player.userId === userId);
    return start ? skillOf(start.player) : null;
  }

  protected async lookOnce(): Promise<void> {
    const { q, text, version } = await this.read();
    const local = this.host.localPlayers();
    const here = local.map((s) => ({ userId: userOf(s).id, socketId: s.id }));
    if (!isQuickIdle(q)) {
      const now = Date.now();
      for (const s of local) if (!this.known.has(s)) movedTo(q, userOf(s).id, s.id);
      const ended = this.host.isPaused('quick') ? endQuickSearch(q) : [];
      const made = advanceQuick(q, now, here);
      const next = JSON.stringify(q);
      // Somebody else changed it: their news come with the next look
      if (next !== text && !(await this.save(next, version))) return;
      if (made.length > 0) this.host.countWaits('quick', made.flatMap((o) => o.players.map((p) => now - p.since)));
      for (const userId of ended) this.host.tellUser(userId, 'queue:ended', { reason: 'paused' });
      for (const o of q.opening) if (made.includes(o) || now - o.at > OPEN_ALONE_MS) void this.open(o);
    }
    for (const s of local) this.known.add(s);
    this.tell(q);
  }

  /** Safe to run on several servers and after a crash at any point: each step is done once. */
  private async open({ roomId, players }: Opening): Promise<void> {
    if (this.busy.has(roomId)) return;
    this.busy.add(roomId);
    try {
      const ids = players.map((p) => p.userId);
      const isBlocked = await Promise.all(
        ids.map(async (id) => (await this.ranked.matches.activeMatch(id)) !== null || (await this.ranked.isQueued(id)))
      );
      const blocked = ids.filter((_, i) => isBlocked[i]);
      if (blocked.length > 0) return void (await this.change((q) => cancelOpening(q, roomId, blocked)));
      if (!(await this.host.openQuickTable(roomId, ids, players.map(skillOf)))) return;
      // False: somebody left, or it took too long
      if (!(await this.change((q) => quickStarted(q, roomId, Date.now())))) this.host.dropQuickTable(roomId);
    } catch (err) {
      console.error('[quick] table not made, trying again:', (err as Error).message);
    } finally {
      this.busy.delete(roomId);
    }
  }

  protected tell(q: QuickState): void {
    for (const socket of this.host.localPlayers()) {
      if (!this.known.has(socket)) continue;
      const userId = userOf(socket).id;
      let told = this.told.get(socket);
      const isNew = !told;
      if (!told) this.told.set(socket, (told = { status: 'null', starts: new Set() }));

      const status = quickStatusFor(q, userId);
      const text = JSON.stringify(status);
      if (text !== told.status) socket.emit('quick:status', status);
      told.status = text;

      for (const start of q.starts) {
        if (start.player.userId !== userId || told.starts.has(start.id)) continue;
        told.starts.add(start.id);
        // A page opened just now is probably the same player coming back
        if (isNew || start.player.socketId === socket.id) void this.seat(socket, start);
      }
    }
  }

  private async seat(socket: Connection, { roomId, player }: QuickStart): Promise<void> {
    this.seating.add(socket);
    try {
      const res = await this.host.takeSeat(socket, roomId, player.playerName);
      if (res.ok) socket.emit('quick:start', { roomId, seat: res.seat });
      // The table is gone, which is not their fault
      else if (socket.connected && socket.id === player.socketId && res.code !== 'IN_MATCH') {
        await this.putBack(roomId, [player.userId], []);
      }
    } catch (err) {
      console.error('[quick] player not seated:', (err as Error).message);
    } finally {
      this.seating.delete(socket);
    }
  }
}
