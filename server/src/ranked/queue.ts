import { userOf } from '../auth/sessions.js';
import type { Connection } from '../net/connection.js';
import type { QueueStore } from '../store/queueStore.js';
import type { Matches } from './matches.js';
import {
  advance,
  answer,
  emptyQueue,
  failed,
  isAccepted,
  isIdle,
  join,
  leave,
  started,
  viewFor,
  type Offer,
  type QueueState,
} from './queueState.js';

/** What the queue needs from the server it runs in. */
export interface QueueHost {
  /** Players connected to this server itself. */
  localPlayers(): Connection[];
  /** The other servers should look at the queue now. If the message is lost, they look a second later. */
  queueChanged(): void;
  /** Makes the table of an accepted match. Safe to repeat. False means: not yet, try again. */
  openRankedTable(matchId: string): Promise<boolean>;
}

const LOOK_EVERY_MS = 1000;
/** The server of the last player to accept starts the match. After this long any other one may. */
const START_ALONE_MS = 3000;

export const rankedRoomId = (matchId: string): string => `RANKED-${matchId}`;

/** What a connection was already told, so everything is said once. */
interface Told {
  since: number;
  status: string;
  offer: string;
  notices: Set<string>;
}

/** This server's end of the shared queue: changes it for its players and tells them what happened. */
export class Queue {
  private told = new WeakMap<Connection, Told>();
  private starting = new Set<string>();
  private timer: NodeJS.Timeout;
  private looking: Promise<void> | null = null;
  private lookAgain = false;
  private closed = false;

  constructor(
    private store: QueueStore,
    private matches: Matches,
    private host: QueueHost,
    private isOpen: () => Promise<boolean>
  ) {
    this.timer = setInterval(() => this.look(), LOOK_EVERY_MS).unref();
  }

  async join(entry: { userId: string; mu: number; sigma: number; partners: string[] }): Promise<void> {
    const now = Date.now();
    await this.change((q) => join(q, { ...entry, since: now, seenAt: now }));
  }

  async leave(userId: string): Promise<void> {
    if (await this.change((q) => leave(q, userId, Date.now()))) await this.matches.declined(userId);
  }

  /** False when the offer is over. */
  async answer(userId: string, offerId: string, accept: boolean): Promise<boolean> {
    let ready: Offer | undefined;
    const result = await this.change((q) => {
      const outcome = answer(q, offerId, userId, accept, Date.now());
      ready = q.offers.find((o) => o.id === offerId && isAccepted(o));
      return outcome;
    });
    if (result === 'declined') await this.matches.declined(userId);
    if (ready) void this.start(ready);
    return result !== 'gone';
  }

  close(): void {
    this.closed = true;
    clearInterval(this.timer);
  }

  // --- The shared state ---

  private async read(): Promise<{ q: QueueState; text: string; version: number }> {
    const { text, version } = await this.store.read();
    return { q: text ? (JSON.parse(text) as QueueState) : emptyQueue(), text: text ?? '', version };
  }

  private async change<T>(run: (q: QueueState) => T): Promise<T> {
    for (let i = 0; i < 30; i++) {
      const { q, text, version } = await this.read();
      const result = run(q);
      const next = JSON.stringify(q);
      if (next === text) return result;
      if (await this.store.write(next, version)) {
        this.host.queueChanged();
        this.tell(q);
        return result;
      }
      await new Promise((ok) => setTimeout(ok, Math.random() * 10 * (i + 1)));
    }
    throw new Error('the ranked queue is too busy');
  }

  /** Looks at the queue now. Calls during a look lead to one more. */
  look(): void {
    if (this.closed) return;
    this.lookAgain = true;
    this.looking ??= (async () => {
      while (this.lookAgain && !this.closed) {
        this.lookAgain = false;
        await this.lookOnce();
      }
    })()
      .catch((err: Error) => console.error('[ranked] queue:', err.message))
      .finally(() => (this.looking = null));
  }

  private async lookOnce(): Promise<void> {
    const { q, text, version } = await this.read();
    if (!isIdle(q)) {
      const now = Date.now();
      const here = new Set(this.host.localPlayers().map((s) => userOf(s).id));
      const silent = advance(q, now, here, q.waiting.length === 0 || (await this.isOpen()));
      const next = JSON.stringify(q);
      if (next !== text) {
        // Somebody else changed it: their news come with the next look
        if (!(await this.store.write(next, version))) return;
        this.host.queueChanged();
      }
      for (const userId of silent) await this.matches.declined(userId, now);
      for (const offer of q.offers) {
        if (offer.acceptedAt && now - offer.acceptedAt > START_ALONE_MS) void this.start(offer);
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
        const active = await Promise.all(offer.players.map((p) => this.matches.activeMatch(p.userId)));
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

  private tell(q: QueueState): void {
    for (const socket of this.host.localPlayers()) {
      const userId = userOf(socket).id;
      let told = this.told.get(socket);
      if (!told) this.told.set(socket, (told = { since: Date.now(), status: 'null', offer: 'null', notices: new Set() }));

      const { status, offer } = viewFor(q, userId);
      for (const n of q.notices) {
        if (n.userId !== userId || told.notices.has(n.id)) continue;
        told.notices.add(n.id);
        // A page opened just now still has to find its match, but not old news
        if (n.event === 'ranked:start' || n.at >= told.since) socket.emit(n.event, n.data);
      }
      const [statusText, offerText] = [JSON.stringify(status), JSON.stringify(offer)];
      if (statusText !== told.status) socket.emit('queue:status', status);
      if (offerText !== told.offer) socket.emit('queue:offer', offer);
      told.status = statusText;
      told.offer = offerText;
    }
  }
}
