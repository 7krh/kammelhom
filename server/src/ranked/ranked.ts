import type { OnlineFailure } from '@kammelhom/engine';
import type { Connection } from '../net/connection.js';
import type { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import type { QueueStore } from '../store/queueStore.js';
import { RankedInfo, type RankedSite } from './info.js';
import { Queue, type QueueHost } from './queue.js';
import { patience } from './queueState.js';
import { ComputerMatches } from './computerMatches.js';

/** Ranked play as the rest of the server sees it. */
export class Ranked extends RankedInfo {
  private queue: Queue;
  readonly computers: ComputerMatches;

  constructor(
    db: Db,
    accounts: Accounts,
    queue: QueueStore,
    private host: QueueHost & RankedSite
  ) {
    super(db, accounts, host);
    this.queue = new Queue(queue, this.matches, host, async () => (await this.opening()).season !== null);
    this.computers = new ComputerMatches(db, this.matches, async () => (await this.opening()).season);
  }

  async joinQueue(userId: string): Promise<{ ok: true } | OnlineFailure> {
    const refused = await this.cannotPlay(userId);
    if (refused) return refused;
    const { season } = await this.opening();
    if (!season) return { ok: false, code: 'RANKED_CLOSED' };
    const [{ rating }, { partners }] = await Promise.all([
      this.matches.rating(userId, season.id),
      this.matches.standing(userId),
    ]);
    await this.queue.join({ userId, mu: rating.mu, sigma: rating.sigma, partners, patience: patience(this.host.play.fillSec) });
    return { ok: true };
  }

  /** False when a match is starting already. */
  stopWaiting(userId: string): Promise<boolean> {
    return this.queue.stopWaiting(userId);
  }

  /** A connection of this server closed. */
  lost(socket: Connection): void {
    this.queue.lost(socket);
  }

  queueSize(): Promise<number> {
    return this.queue.size();
  }

  isQueued(userId: string): Promise<boolean> {
    return this.queue.has(userId);
  }

  /** Another server changed the queue. */
  queueChanged(): void {
    this.queue.look();
  }

  close(): void {
    this.queue.close();
    this.computers.close();
  }
}
