import type { PlayerReportReason } from '@kammelhom/engine';
import type { Profile } from '../store/accounts.js';
import { update, type Db, type Item, type Key, type Page } from '../store/db.js';

export interface ReportItem extends Item {
  table: string;
  by: string;
  about: string;
  reason: PlayerReportReason;
  /** The last chat lines of the reported player. */
  said?: string[];
  /** Among the finished games. */
  game?: string;
  decision?: DecisionItem;
}

/** What staff decided. `before` and `after` are what it changed in the account, to take it back. */
export interface DecisionItem {
  by: string;
  at: number;
  action: 'nothing' | 'warn' | 'ban' | 'mute' | 'rename';
  until?: number;
  before?: Partial<Changed>;
  after?: Partial<Changed>;
}
export type Changed = Pick<Profile, 'bannedUntil' | 'mutedUntil' | 'displayName' | 'nameChosen'>;

/** Finds the reports about one player. */
export interface AboutItem extends Item {
  report: Key;
}
export const aboutPk = (userId: string) => `REPORTED#${userId}`;

/** Takes the names of a deleted player out of what was decided about them. */
export async function forgetInReports(db: Db, userId: string): Promise<void> {
  let after: string | undefined;
  do {
    const page: Page<AboutItem> = await db.query<AboutItem>(aboutPk(userId), { after });
    for (const { report } of page.items) {
      await update<ReportItem>(db, report, (r) =>
        r?.decision?.before ? { ...r, decision: { ...r.decision, before: undefined, after: undefined } } : null
      );
    }
    after = page.next;
  } while (after);
}
