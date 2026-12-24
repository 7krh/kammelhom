import { randomUUID } from 'node:crypto';
import { staffCan, type AdminLogLine, type AdminPerson, type LogAction, type StaffRole } from '@kammelhom/engine';
import { isAbove } from '../auth/staff.js';
import type { Accounts, Profile } from '../store/accounts.js';
import { inSeconds, update, type Db, type Item, type Page } from '../store/db.js';
import type { Actor } from './gate.js';

export type LogEntry = Pick<AdminLogLine, 'until' | 'oldName' | 'text' | 'role' | 'game' | 'points'> & {
  action: LogAction;
  about?: string;
  report?: string;
};
/** Holds ids. Names are looked up when it is read, so a deleted player leaves none behind. */
export type LogItem = Item & Omit<LogEntry, 'about'> & { at: number; byId?: string; byRole?: StaffRole; aboutId?: string };
/** Lines from before roles. */
type OldLine = { by?: string; about?: AdminPerson };

const LOG = 'ADMIN_LOG';
const KEPT_MS = 365 * 86_400_000;
const PAGE = 30;
export const logOf = (userId: string): string => `${LOG}#${userId}`;

export const personOf = (id: string, profile: Profile | null): AdminPerson => ({
  id,
  name: profile?.displayName ?? '',
  avatarUrl: profile?.avatarUrl,
});

/** Takes old names and notes out of the lines about a player who was deleted. */
export async function forgetInLog(db: Db, userId: string): Promise<void> {
  let after: string | undefined;
  do {
    const page: Page<LogItem> = await db.queryIndex<LogItem>(logOf(userId), { after });
    for (const { pk, sk, oldName, text } of page.items) {
      if (oldName ?? text) await update<LogItem>(db, { pk, sk }, (l) => l && { ...l, oldName: undefined, text: undefined });
    }
    after = page.next;
  } while (after);
}

/** What staff did. Nothing here changes or removes a line. */
export class AdminLog {
  private last = 0;

  constructor(private db: Db, private accounts: Accounts) {}

  /** For the same write as what it tells about. */
  line({ id, role }: Actor, { about, ...entry }: LogEntry): LogItem {
    // Two lines of one moment keep their order
    const at = (this.last = Math.max(Date.now(), this.last + 1));
    const time = new Date(at).toISOString();
    // Also in the server's own log, which the game cannot delete
    console.log(`[admin] ${JSON.stringify({ by: id, byRole: role, about, ...entry, text: undefined, oldName: undefined })}`);
    return {
      pk: LOG,
      sk: `${time}#${randomUUID()}`,
      ...(about && { gpk: logOf(about), gsk: time }),
      ttl: inSeconds(at + KEPT_MS),
      at,
      byId: id,
      byRole: role,
      aboutId: about,
      ...entry,
    };
  }

  async add(actor: Actor, entry: LogEntry): Promise<void> {
    await this.db.write({ put: this.line(actor, entry), expect: 'new' });
  }

  async about(userId: string): Promise<AdminLogLine[]> {
    return this.view((await this.db.queryIndex<LogItem>(logOf(userId), { reverse: true, limit: 20 })).items);
  }

  /** The newest first: with `log` everything about people below the reader, else only what they did themselves. */
  async page(reader: Actor, after?: string): Promise<{ log: AdminLogLine[]; next?: string }> {
    const found: LogItem[] = [];
    let next = after;
    // The lines of one person can be far apart. A page may be short, and `next` goes on
    const seesAll = staffCan(reader.role, 'log');
    for (let i = 0; i < (seesAll ? 1 : 5) && found.length < PAGE; i++) {
      const page: Page<LogItem> = await this.db.query<LogItem>(LOG, { reverse: true, limit: PAGE, after: next });
      found.push(...page.items.filter((l) => seesAll || l.byId === reader.id));
      next = page.next;
      if (!next) break;
    }
    const isShown = await Promise.all(found.map((l) => this.mayRead(reader, l)));
    return { log: await this.view(found.filter((_, i) => isShown[i])), next };
  }

  private async mayRead({ id, role }: Actor, { byId, aboutId }: LogItem): Promise<boolean> {
    if (role === 'owner' || byId === id || !aboutId) return true;
    const about = await this.accounts.get(aboutId);
    return !about || isAbove(role, about);
  }

  private async view(items: LogItem[]): Promise<AdminLogLine[]> {
    const ids = [...new Set(items.flatMap((l) => [l.byId, l.aboutId]).filter((id) => id !== undefined))];
    const people = new Map(await Promise.all(ids.map(async (id) => [id, personOf(id, await this.accounts.get(id))] as const)));
    return items.map((l) => {
      const old = l as OldLine;
      const { at, byRole, action, until, oldName, text, role, game, points } = l;
      return {
        at,
        by: l.byId ? people.get(l.byId)! : { id: '', name: old.by ?? '' },
        byRole,
        about: l.aboutId ? people.get(l.aboutId) : old.about,
        action, until, oldName, text, role, game, points,
      };
    });
  }
}
