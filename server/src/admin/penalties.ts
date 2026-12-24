import {
  FOREVER,
  MODERATOR_LONGEST_MS,
  type AdminAction,
  type OnlineError,
  type StaffMessage,
} from '@kammelhom/engine';
import { randomUUID } from 'node:crypto';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { LiveSessions } from '../auth/liveSessions.js';
import { isAbove } from '../auth/staff.js';
import { cleanText } from '../net/parse.js';
import type { Matches } from '../ranked/matches.js';
import { profileKey, seen, type Accounts, type Profile } from '../store/accounts.js';
import type { Db, Write } from '../store/db.js';
import { overLimit } from '../store/limits.js';
import { alertOwner } from './alerts.js';
import type { KickAnswer } from '../rooms/staffActions.js';
import type { Actor } from './gate.js';
import type { AdminLog } from './log.js';

const HOUR_MS = 3_600_000;
/** Penalties one person may give in an hour, so a stolen account cannot ban everybody. */
const PER_HOUR = { admin: 30, moderator: 10 };

export function parseAction(body: unknown): AdminAction | null {
  const { action, until, name, text, reason } = (body ?? {}) as Record<string, unknown>;
  switch (action) {
    case 'rename': {
      const clean = cleanText(name, 24);
      return clean ? { action, name: clean } : null;
    }
    case 'note':
    case 'tell': {
      const clean = cleanText(text, 300);
      return clean ? { action, text: clean } : null;
    }
    case 'signOut':
    case 'hidePicture':
    case 'showPicture':
    case 'kick':
      return { action };
    case 'ban':
    case 'mute':
    case 'rankedBan':
      return typeof until === 'number' && Number.isSafeInteger(until) && until >= 0 && until <= FOREVER
        ? { action, until, reason: cleanText(reason, 200) || undefined }
        : null;
    default:
      return null;
  }
}

export type Failed = { code: OnlineError; retryAt?: number };
interface Options {
  /** The staff sign-in was a moment ago. */
  isFresh: boolean;
  report?: string;
  /** What is already there stays if it is longer. */
  neverShorter?: boolean;
  /** What must be written together with it, or why it cannot be done any more. Asked again when somebody was faster. */
  also?: (before: Profile, after: Profile) => Promise<Write[] | Failed>;
}

/** Everything staff can do to a player, checked, limited and written down in one place. */
export class Penalties {
  constructor(
    private db: Db,
    private accounts: Accounts,
    private matches: Matches,
    private log: AdminLog,
    private live: LiveSessions,
    private rooms: RoomManager
  ) {}

  /** Null when it was done. */
  async act(actor: Actor, id: string, asked: AdminAction, { isFresh, report, neverShorter, also }: Options): Promise<Failed | null> {
    const wanted = 'until' in asked ? asked.until : 0;
    const isLong = wanted > Date.now() + MODERATOR_LONGEST_MS + 60_000;
    if (isLong && actor.role === 'moderator') return { code: 'NOT_ALLOWED' };
    const about = await this.accounts.get(id);
    if (!about) return { code: 'NOT_FOUND' };
    if (!isAbove(actor.role, about)) return { code: 'NOT_ALLOWED' };
    if (isLong && !isFresh) return { code: 'FRESH_SIGN_IN' };
    const isPenalty = wanted > Date.now() || !['ban', 'mute', 'rankedBan', 'note', 'showPicture'].includes(asked.action);
    if (isPenalty && (actor.role === 'admin' || actor.role === 'moderator')) {
      const retryAt = await overLimit(this.db, 'staff-penalties', actor.id, PER_HOUR[actor.role], HOUR_MS);
      if (retryAt) {
        alertOwner(`⚠️ ${await this.nameOf(actor)} (${actor.role}) reached the limit of ${PER_HOUR[actor.role]} penalties in an hour.`);
        return { code: 'LIMIT', retryAt };
      }
    }
    if (asked.action === 'kick') {
      const { answers } = await this.rooms.askServers<KickAnswer>({ what: 'kick', userId: id });
      if (!answers.some((a) => a.kicked)) return { code: 'NOT_FOUND' };
      await this.log.add(actor, { about: id, action: 'kick' });
      return null;
    }
    const text = 'text' in asked ? asked.text : 'reason' in asked ? asked.reason : undefined;
    for (let i = 0; i < 10; i++) {
      const before = await this.accounts.get(id);
      if (!before) return { code: 'NOT_FOUND' };
      if (!isAbove(actor.role, before)) return { code: 'NOT_ALLOWED' };
      const after = { ...before };
      const already = (asked.action === 'ban' ? before.bannedUntil : asked.action === 'mute' ? before.mutedUntil : 0) ?? 0;
      const until = neverShorter ? Math.max(wanted, already) : wanted;
      if (asked.action === 'rename') Object.assign(after, { displayName: asked.name, nameChosen: true });
      else if (asked.action === 'signOut') after.signedOutAt = Date.now();
      else if (asked.action === 'ban') after.bannedUntil = until || undefined;
      else if (asked.action === 'mute') after.mutedUntil = until || undefined;
      else if (asked.action === 'hidePicture') Object.assign(after, { pictureHidden: true, avatarUrl: undefined });
      else if (asked.action === 'showPicture') delete after.pictureHidden;
      const isTold = asked.action === 'tell' || (text !== undefined && until > Date.now());
      if (isTold) after.told = { id: randomUUID(), kind: asked.action as StaffMessage['kind'], text: text!, until: until || undefined };
      const more = (await also?.(before, after)) ?? [];
      if (!Array.isArray(more)) return more;
      const line = this.log.line(actor, {
        about: id,
        report,
        action: asked.action,
        until: 'until' in asked ? until : undefined,
        text,
        oldName: asked.action === 'rename' ? before.displayName : undefined,
      });
      const isDone = await this.db.write(
        // Keeps when the player was last here
        { put: { ...seen(after), lastSeenAt: before.lastSeenAt, ttl: before.ttl, ...profileKey(id) } as Profile, expect: before.v! },
        { put: line, expect: 'new' },
        ...(asked.action === 'rankedBan' ? [await this.matches.rankedBan(id, until)] : []),
        ...more
      );
      if (!isDone) continue;
      await this.live.changed(id);
      if (isTold) void this.rooms.askServers({ what: 'told', userId: id });
      if (wanted >= FOREVER) alertOwner(`🔨 ${await this.nameOf(actor)} (${actor.role}): ${asked.action} for good.`);
      return null;
    }
    return { code: 'UNAVAILABLE' };
  }

  private async nameOf({ id }: Actor): Promise<string> {
    return (await this.accounts.get(id))?.displayName ?? id;
  }
}
