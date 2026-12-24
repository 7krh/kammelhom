import type { PlayMode } from '@kammelhom/engine';
import { userOf } from '../auth/sessions.js';
import type { Connection } from '../net/connection.js';
import type { QueueStore } from '../store/queueStore.js';
import { isComputer } from './computers.js';
import type { Matches } from './matches.js';
import {
  advance,
  emptyQueue,
  endSearch,
  failed,
  isIdle,
  join,
  lostConnection,
  QUEUE,
  searchingIn,
  started,
  stopWaiting,
  statusFor,
  type Offer,
  type QueueState,
} from './queueState.js';
import { SharedQueue } from './sharedQueue.js';

/** What the queue needs from the server it runs in. */
export interface QueueHost {
  /** Players connected to this server itself. */
  localPlayers(): Connection[];
  /** The other servers should look at the queue now. If the message is lost, they look a second later. */
  queueChanged(): void;
  /** Makes the table of a match. Safe to repeat. False means: not yet, try again. */
  openRankedTable(matchId: string): Promise<boolean>;
  /** How long the people of a new match had waited. */
  countWaits(mode: 'ranked' | 'quick', ms: number[]): void;
  /** No new matches between people. */
  isPaused(mode: PlayMode): boolean;
}

export const rankedRoomId = (matchId: string): string => `RANKED-${matchId}`;

/** What a connection was already told, so everything is said once. */
interface Told {
  since: number;
  status: string;
  notices: Set<string>;
}

/** This server's end of the shared queue: changes it for its players and tells them what happened. */
export class Queue extends SharedQueue<QueueState> {
  private told = new WeakMap<Connection, Told>();
  private starting = new Set<string>();

  constructor(
    store: QueueStore,
    private matches: Matches,
    private host: QueueHost,
    private isOpen: () => Promise<boolean>
  ) {
    super('ranked', store, emptyQueue, host);
  }

  async join(entry: { userId: string; mu: number; sigma: number; partners: string[]; patience: number }): Promise<void> {
    const now = Date.now();
    await this.change((q) => join(q, { ...entry, since: now, seenAt: now }));
  }

  /** False when a match is starting already. */
  stopWaiting(userId: string): Promise<boolean> {
    return this.change((q) => stopWaiting(q, userId));
  }

  /** A connection of this server closed. With another one the player is seen again at the next look. */
  lost(socket: Connection): void {
    if ((this.told.get(socket)?.status ?? 'null') === 'null') return;
    this.change((q) => lostConnection(q, userOf(socket).id, Date.now())).catch((err: Error) => console.error('[ranked]', err.message));
  }

  async has(userId: string): Promise<boolean> {
    return statusFor((await this.read()).q, userId) !== null;
  }

  async size(): Promise<number> {
    return searchingIn((await this.read()).q);
  }

  // --- Looking ---

  protected async lookOnce(): Promise<void> {
    const { q, text, version } = await this.read();
    if (!isIdle(q)) {
      const now = Date.now();
      const here = new Set(this.host.localPlayers().map((s) => userOf(s).id));
      const before = q.offers;
      if (this.host.isPaused('ranked')) endSearch(q, 'paused', now);
      const found = advance(q, now, here, q.waiting.length === 0 || (await this.isOpen()));
      const next = JSON.stringify(q);
      if (next !== text) {
        // Somebody else changed it: their news come with the next look
        if (!(await this.save(next, version))) return;
        const people = found.flatMap((o) => o.players).filter((p) => !isComputer(p.userId));
        if (people.length > 0) this.host.countWaits('ranked', people.map((p) => now - p.since));
      }
      // Given up, though its match may be saved already: without this its players would count as playing
      for (const { id } of before.filter((o) => !q.offers.includes(o))) {
        await this.matches.finish(id, { winner: null, left: [], score: [0, 0], seed: '' });
      }
      for (const offer of q.offers) {
        const isMine = found.includes(offer);
        if (isMine || now > offer.expiresAt - QUEUE.startWithinMs + QUEUE.startAloneMs) void this.start(offer);
      }
    }
    this.tell(q);
  }

  // --- Starting a match ---

  /** Safe to run on several servers and after a crash at any point: each step is done once. */
  private async start(offer: Offer): Promise<void> {
    const { id } = offer;
    if (this.starting.has(id)) return;
    this.starting.add(id);
    try {
      const season = await this.matches.seasons.current();
      if (!season) return void (await this.change((q) => failed(q, id, [], Date.now())));
      const match = await this.matches.start(id, offer.players, offer.searching, season);
      if (!match) {
        const active = await Promise.all(offer.players.map((p) => (isComputer(p.userId) ? null : this.matches.activeMatch(p.userId))));
        const blocked = offer.players.map((p) => p.userId).filter((_, i) => active[i]);
        // Nobody is: two writes only met at the same moment, and the next look tries again
        if (blocked.length > 0) await this.change((q) => failed(q, id, blocked, Date.now()));
        return;
      }
      if (match.status === 'active' && !(await this.host.openRankedTable(id))) return;
      if (await this.change((q) => started(q, id, rankedRoomId(id), Date.now()))) return;
      // It took so long that the players were sent back to the queue
      await this.matches.finish(id, { winner: null, left: [], score: [0, 0], seed: '' });
    } catch (err) {
      console.error('[ranked] match not started, trying again:', (err as Error).message);
    } finally {
      this.starting.delete(id);
    }
  }

  // --- Telling players ---

  protected tell(q: QueueState): void {
    for (const socket of this.host.localPlayers()) {
      const userId = userOf(socket).id;
      let told = this.told.get(socket);
      if (!told) this.told.set(socket, (told = { since: Date.now(), status: 'null', notices: new Set() }));

      const status = statusFor(q, userId);
      for (const n of q.notices) {
        if (n.userId !== userId || told.notices.has(n.id)) continue;
        told.notices.add(n.id);
        // A page opened just now still has to find its match, but not old news
        if (n.event === 'ranked:start' || n.at >= told.since) socket.emit(n.event, n.data);
      }
      const statusText = JSON.stringify(status);
      if (statusText !== told.status) socket.emit('queue:status', status);
      told.status = statusText;
    }
  }
}
