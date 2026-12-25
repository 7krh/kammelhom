import {
  FOREVER,
  MODERATOR_LONGEST_MS,
  WARNING_MS,
  staffCan,
  type AdminAction,
  type OnlineError,
  type StaffMessage,
} from '@kammelhom/engine';
import { randomUUID } from 'node:crypto';
import type { LiveSide } from '../live/liveSide.js';
import { inBackground } from '../net/background.js';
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
/** What one person may do to others in an hour, so a stolen account cannot ban everybody or end every game. */
const PER_HOUR = { admin: 30, moderator: 10 };

const MOST_POINTS = 10_000;
/** The warnings that still count. */
export const warningsOf = ({ warnings = [] }: Pick<Profile, 'warnings'>): number[] => warnings.filter((at) => at > Date.now() - WARNING_MS);

export function parseAction(body: unknown): AdminAction | null {
  const { action, until, name, text, reason, points } = (body ?? {}) as Record<string, unknown>;
  switch (action) {
    case 'rename': {
      const clean = cleanText(name, 24);
      return clean ? { action, name: clean } : null;
    }
    case 'note':
    case 'tell':
    case 'warn':
    case 'resetRank': {
      const clean = cleanText(text, 300);
      return clean ? { action, text: clean } : null;
    }
    case 'points': {
      const clean = cleanText(text, 300);
      return clean && typeof points === 'number' && Number.isInteger(points) && points >= 0 && points <= MOST_POINTS
        ? { action, points, text: clean }
        : null;
    }
    case 'follow':
    case 'unfollow':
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
    private live: LiveSide
  ) {}

  /** Null when it was done. */
  async act(actor: Actor, id: string, asked: AdminAction, { isFresh, report, neverShorter, also }: Options): Promise<Failed | null> {
    const wanted = 'until' in asked ? asked.until : 0;
    const isGood = wanted <= Date.now() && ['ban', 'mute', 'rankedBan', 'note', 'showPicture', 'follow', 'unfollow'].includes(asked.action);
    const isLong = wanted > Date.now() + MODERATOR_LONGEST_MS + 60_000;
    if (isLong && actor.role === 'moderator') return { code: 'NOT_ALLOWED' };
    const about = await this.accounts.get(id);
    if (!about) return { code: 'NOT_FOUND' };
    if (!isAbove(actor.role, about)) return { code: 'NOT_ALLOWED' };
    const isRank = asked.action === 'points' || asked.action === 'resetRank';
    if (isRank && !staffCan(actor.role, 'ranks')) return { code: 'NOT_ALLOWED' };
    if ((isLong || isRank) && !isFresh) return { code: 'FRESH_SIGN_IN' };
    if (!isGood) {
      // Whoever reported somebody leaves the decision to others, also here
      const isParty = !report && actor.role !== 'owner' && (await this.matches.reportsAbout(id)).some((r) => r.by === actor.id && !r.decision);
      if (isParty) return { code: 'NOT_ALLOWED' };
      const limited = await this.limited(actor);
      if (limited) return limited;
    }
    if (asked.action === 'signOut') {
      const { answers, silent } = await this.live.ask<boolean>({ what: 'together', userId: id, by: actor.id });
      if (answers.includes(true)) return { code: 'NOT_ALLOWED' };
      // They may be in one match on a server that did not answer. With no server up, nobody plays
      if (silent > 0 && !(await this.live.now()).offline) return { code: 'UNAVAILABLE' };
    }
    if (asked.action === 'kick') {
      const { answers, silent } = await this.live.ask<KickAnswer>({ what: 'kick', userId: id, by: actor.id });
      if (answers.some((a) => a.ownMatch)) return { code: 'NOT_ALLOWED' };
      const done = answers.find((a) => a.kicked);
      if (!done && silent === 0) return { code: 'NOT_FOUND' };
      await this.log.add(actor, { about: id, action: 'kick', game: done?.record });
      // Written down all the same: whoever did not answer may still do it
      return done ? null : { code: 'UNAVAILABLE' };
    }
    const text = 'text' in asked ? asked.text : 'reason' in asked ? asked.reason : undefined;
    for (let i = 0; i < 10; i++) {
      const before = await this.accounts.get(id);
      if (!before) return { code: 'NOT_FOUND' };
      if (!isAbove(actor.role, before)) return { code: 'NOT_ALLOWED' };
      // The reason for a penalty stays until it was read
      const isUnread = before.told !== undefined && before.told.kind !== 'tell';
      if ((asked.action === 'tell' || asked.action === 'warn') && isUnread) return { code: 'ALREADY_DONE' };
      const after = { ...before };
      const already = (asked.action === 'ban' ? before.bannedUntil : asked.action === 'mute' ? before.mutedUntil : 0) ?? 0;
      const until = neverShorter ? Math.max(wanted, already) : wanted;
      if (asked.action === 'rename') Object.assign(after, { displayName: asked.name, nameChosen: true });
      else if (asked.action === 'signOut') after.signedOutAt = Date.now();
      else if (asked.action === 'ban') after.bannedUntil = until || undefined;
      else if (asked.action === 'mute') after.mutedUntil = until || undefined;
      else if (asked.action === 'hidePicture') Object.assign(after, { pictureHidden: true, avatarUrl: undefined });
      else if (asked.action === 'showPicture') delete after.pictureHidden;
      else if (asked.action === 'warn') after.warnings = [...warningsOf(before), Date.now()];
      else if (asked.action === 'follow') after.followed = true;
      else if (asked.action === 'unfollow') delete after.followed;
      const moved = asked.action === 'points' ? await this.matches.movePoints(id, asked.points) : null;
      const reset = asked.action === 'resetRank' ? await this.matches.resetRank(id) : null;
      if (isRank && !moved && !reset) return { code: 'NOT_FOUND' };
      const isTold = asked.action === 'tell' || asked.action === 'warn' || (isRank && !isUnread) || (text !== undefined && until > Date.now());
      if (!isTold && 'until' in asked && until <= Date.now() && before.told?.kind === asked.action) after.told = undefined;
      if (isTold) after.told = { id: randomUUID(), kind: asked.action as StaffMessage['kind'], text: text!, until: until || undefined };
      const more = (await also?.(before, after)) ?? [];
      if (!Array.isArray(more)) return more;
      const line = this.log.line(actor, {
        about: id,
        report,
        action: asked.action,
        until: 'until' in asked ? until : undefined,
        text,
        points: moved?.points,
        oldName: asked.action === 'rename' ? before.displayName : undefined,
      });
      const isDone = await this.db.write(
        // Keeps when the player was last here
        { put: { ...seen(after), lastSeenAt: before.lastSeenAt, ttl: before.ttl, ...profileKey(id) } as Profile, expect: before.v! },
        { put: line, expect: 'new' },
        ...(moved ? [moved.write] : reset ? [reset] : []),
        ...(asked.action === 'rankedBan' ? [await this.matches.rankedBan(id, until)] : []),
        ...more
      );
      if (!isDone) continue;
      await this.live.changed(id);
      if (isTold) inBackground(this.live.ask({ what: 'told', userId: id }), 'admin');
      if (wanted >= FOREVER) alertOwner(`🔨 ${await this.nameOf(actor)} (${actor.role}): ${asked.action} for good.`);
      return null;
    }
    return { code: 'UNAVAILABLE' };
  }

  /** Counts one more thing this person did to others. The owner has no limit. */
  async limited(actor: Actor): Promise<Failed | null> {
    if (actor.role !== 'admin' && actor.role !== 'moderator') return null;
    const max = PER_HOUR[actor.role];
    const retryAt = await overLimit(this.db, 'staff-penalties', actor.id, max, HOUR_MS);
    if (!retryAt) return null;
    alertOwner(`⚠️ ${await this.nameOf(actor)} (${actor.role}) reached the limit of ${max} actions in an hour.`);
    return { code: 'LIMIT', retryAt };
  }

  private async nameOf({ id }: Actor): Promise<string> {
    return (await this.accounts.get(id))?.displayName ?? id;
  }
}
