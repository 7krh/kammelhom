import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { validTablePreferences, type MatchKind, type SignInMethod, type StaffMessage, type TablePreferences } from '@kammelhom/engine';
import type { StaffPost } from '../auth/staff.js';
import type { Leagues } from '../leagues/leagues.js';
import { isFineName } from '../net/words.js';
import type { Skill } from '../ranked/rating.js';
import { keyedHash } from '../auth/crypto.js';
import { forgetGames, gamesFor } from '../games/finished.js';
import { forgetNetworks, networksFor } from '../net/networks.js';
import { forgetTickets, ticketsFor } from '../support/tickets.js';
import { newStanding, standingKey, type Standing } from '../ranked/standing.js';
import { forgetInLog } from '../admin/log.js';
import { forgetInReports } from '../ranked/reported.js';
import { DayStats, dayName } from './stats.js';
import { inSeconds, update, type Db, type Item, type Key, type Page, type Write } from './db.js';

export const VALID_VOICE_ACTORS = [
  'voice-1',
  'voice-2',
  'voice-3',
  'voice-4',
  'voice-5',
  'voice-6',
  'voice-7',
  'voice-8',
] as const;

export type VoiceActorId = (typeof VALID_VOICE_ACTORS)[number];

export interface UserPreferences extends Partial<TablePreferences> {
  voiceActor: VoiceActorId;
  sfxEnabled: boolean;
  voiceEnabled: boolean;
  defaultRuleMode: 'qayd' | 'guided';
  defaultTurnTimeoutSec: 0 | 10 | 15 | 30;
  /** Preference: `Bidding predetermination` (`تحديد شراء مسبق`) */
  biddingPredetermination?: boolean;
  /** Preference: `Sawa Confirmation` (`تأكيد السوا`) */
  sawaConfirmation?: boolean;
}

/** What a player gets about their own account. */
export interface UserAccount {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  /** `left`: how many of the losses are matches the player walked out of. */
  stats: { played: number; wins: number; losses: number; left?: number };
  preferences: UserPreferences;
  createdAt: number;
  lastSeenAt: number;
}

/** A way to sign in. `subject` is Discord's or Google's id of the player, the email address, or the username in small letters. */
export interface LinkedMethod {
  method: SignInMethod;
  subject: string;
  label: string;
}

/** What Discord, Google or a code told us about a player. */
export interface Identity extends LinkedMethod {
  name?: string;
  avatarUrl?: string;
}

interface IdentityItem extends Item {
  userId: string;
}

/** Hashes only. They are part of the identity, so they go with it and are in no download. */
export interface PasswordSecrets {
  password: string;
  recovery: string;
}
export type PasswordItem = IdentityItem & PasswordSecrets;

/** The stored account. An account without sign-in methods is a guest. */
export interface Profile extends Item, UserAccount {
  methods: LinkedMethod[];
  /** The player picked the name, so Discord's or Google's no longer replaces it. */
  nameChosen?: boolean;
  /** Sessions that started before this are over. */
  signedOutAt?: number;
  /** The player asked for deletion. Signing in before this time undoes it. */
  deleteAt?: number;
  /** Hidden: finds quick play tables of the same strength. */
  quickSkill?: Skill;
  /** Set by an admin. */
  bannedUntil?: number;
  mutedUntil?: number;
  /** From staff, until the player closes it. */
  told?: StaffMessage;
  /** When staff warned them. */
  warnings?: number[];
  /** Staff keep an eye on them. */
  followed?: true;
  /** Staff took the picture away, and a new one from Discord or Google stays hidden too. */
  pictureHidden?: true;
  /** Helps to run the game. */
  staff?: StaffPost;
  /** The last days this account was counted as a visitor and as a player. */
  visitDay?: string;
  playDay?: string;
}

/** Penalties that still run when a login leaves its account. Whoever uses that login next has them again. */
interface KeptBans extends Item {
  bannedUntil?: number;
  mutedUntil?: number;
  rankedUntil?: number;
}
const bansKey = ({ method, subject }: Pick<LinkedMethod, 'method' | 'subject'>): Key => ({
  pk: `BANNED#${keyedHash(`${method}:${subject}`)}`,
  sk: 'BANNED',
});
const WEEK_MS = 7 * 86_400_000;
const later = (a = 0, b = 0): number | undefined => Math.max(a, b) || undefined;

const DEFAULT_PREFERENCES: UserPreferences = {
  voiceActor: 'voice-1',
  sfxEnabled: true,
  voiceEnabled: true,
  defaultRuleMode: 'qayd',
  defaultTurnTimeoutSec: 15,
  biddingPredetermination: true,
  sawaConfirmation: true,
};

/** One day more than a guest's session: afterwards nobody can reach the account any more. */
const GUEST_KEPT_MS = 31 * 86_400_000;
/** How long a player can undo the deletion of their account. */
const UNDO_MS = 7 * 86_400_000;
const DELETIONS = 'DELETIONS';
const PLAYERS = 'PLAYERS';
/** Lists who has a role. What the role is, only their account says. */
export const TEAM = 'TEAM';
const searchName = (name: string): string => name.trim().toLowerCase() || '-';

export const userPk = (userId: string): string => `USER#${userId}`;
export const profileKey = (userId: string): Key => ({ pk: userPk(userId), sk: 'PROFILE' });
export const identityKey = ({ method, subject }: Pick<LinkedMethod, 'method' | 'subject'>): Key => ({
  pk: `IDENTITY#${method}#${subject}`,
  sk: 'IDENTITY',
});

export function isValidVoiceActor(v: unknown): v is VoiceActorId {
  return typeof v === 'string' && (VALID_VOICE_ACTORS as readonly string[]).includes(v);
}

function isValidTimeout(v: unknown): v is 0 | 10 | 15 | 30 {
  return v === 0 || v === 10 || v === 15 || v === 30;
}

/** Keeps only known settings with valid values. */
function validPreferences(patch: Partial<UserPreferences>): Partial<UserPreferences> {
  const out: Partial<UserPreferences> = validTablePreferences(patch as Record<string, unknown>);
  if (isValidVoiceActor(patch.voiceActor)) out.voiceActor = patch.voiceActor;
  if (patch.defaultRuleMode === 'qayd' || patch.defaultRuleMode === 'guided') {
    out.defaultRuleMode = patch.defaultRuleMode;
  }
  if (isValidTimeout(patch.defaultTurnTimeoutSec)) out.defaultTurnTimeoutSec = patch.defaultTurnTimeoutSec;
  for (const key of ['sfxEnabled', 'voiceEnabled', 'biddingPredetermination', 'sawaConfirmation'] as const) {
    if (typeof patch[key] === 'boolean') out[key] = patch[key];
  }
  return out;
}

export function newProfile(userId: string, displayName = 'لاعب'): Profile {
  const now = Date.now();
  return seen({
    ...profileKey(userId),
    userId,
    displayName,
    stats: { played: 0, wins: 0, losses: 0 },
    preferences: { ...DEFAULT_PREFERENCES },
    methods: [],
    createdAt: now,
    lastSeenAt: now,
  });
}

/** Notes that the player was here. Guests are forgotten when they stay away. */
export function seen(profile: Profile): Profile {
  const now = Date.now();
  const ttl = profile.methods.length === 0 ? inSeconds(now + GUEST_KEPT_MS) : undefined;
  // A voice that is no longer in the game
  const preferences = isValidVoiceActor(profile.preferences.voiceActor)
    ? profile.preferences
    : { ...profile.preferences, voiceActor: DEFAULT_PREFERENCES.voiceActor };
  // Admins find players by the start of their name
  const listed = profile.deleteAt === undefined ? { gpk: PLAYERS, gsk: searchName(profile.displayName) } : {};
  return { ...profile, ...listed, preferences, lastSeenAt: now, ttl };
}

/** Leaves out sign-in methods and everything else that is only for the server. */
export function accountView(p: Profile): UserAccount {
  const { userId, displayName, avatarUrl, stats, preferences, createdAt, lastSeenAt } = p;
  return { userId, displayName, avatarUrl, stats, preferences, createdAt, lastSeenAt };
}

const hasPicture = (method: SignInMethod) => method === 'discord' || method === 'google';

/** Discord or Google gives the name and picture, whichever was added first. */
function withIdentity(profile: Profile, identity: Identity): Profile {
  const { method, subject, label, name, avatarUrl } = identity;
  const isNew = !profile.methods.some((m) => m.method === method);
  const linked = { method, subject, label };
  const methods = isNew ? [...profile.methods, linked] : profile.methods.map((m) => (m.method === method ? linked : m));
  const leads = methods.find((m) => hasPicture(m.method)) === linked;
  return seen({
    ...profile,
    methods,
    displayName: leads && name && !profile.nameChosen && isFineName(name) ? name : profile.displayName,
    avatarUrl: profile.pictureHidden ? undefined : leads ? avatarUrl : profile.avatarUrl,
  });
}

function withoutMethod(profile: Profile, method: SignInMethod): Profile {
  const hadPicture = profile.methods.find((m) => hasPicture(m.method))?.method === method;
  return {
    ...profile,
    methods: profile.methods.filter((m) => m.method !== method),
    avatarUrl: hadPicture ? undefined : profile.avatarUrl,
  };
}

/** Tries again while `attempt` answers undefined, because something changed in between. */
async function retry<T>(attempt: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 10; i++) {
    const result = await attempt();
    if (result !== undefined) return result;
    await new Promise((ok) => setTimeout(ok, Math.random() * 20 * (i + 1)));
  }
  throw new Error('accounts: too many writers');
}

export class Accounts {
  readonly days: DayStats;

  constructor(private db: Db, private leagues: Pick<Leagues, 'hasAny' | 'forgetUser'>) {
    this.days = new DayStats(db);
  }

  /** `userId` only for guests from before accounts were in the database. */
  async createGuest(userId: string = randomUUID()): Promise<string> {
    await this.db.write({ put: newProfile(userId), expect: 'new' });
    return userId;
  }

  get(userId: string): Promise<Profile | null> {
    return this.db.get<Profile>(profileKey(userId));
  }

  /** The player opened the game. A guest's name comes from the game until they pick one. */
  async sync(userId: string, guestName: string): Promise<Profile | null> {
    const today = dayName();
    let isFirstToday = false;
    let isNew = false;
    /** The day they were new, on their second day. */
    let firstDay: string | null = null;
    const profile = await update<Profile>(this.db, profileKey(userId), (p) => {
      if (!p || p.deleteAt !== undefined) return null;
      isFirstToday = p.visitDay !== today;
      const born = dayName(p.createdAt);
      isNew = p.visitDay === undefined && born === today;
      firstDay = isFirstToday && p.visitDay === born && Date.now() - p.createdAt < WEEK_MS ? born : null;
      const isNamed = p.nameChosen || p.methods.length > 0;
      return seen({ ...p, visitDay: today, ...(!isNamed && guestName && { displayName: guestName }) });
    });
    if (profile && isFirstToday) void this.days.add({ visitors: 1, newPlayers: isNew ? 1 : 0 });
    if (profile && firstDay) void this.days.add({ returned: 1 }, firstDay);
    return profile;
  }

  /** Counts a match that began, and its people if it is their first today. */
  async countStart(kind: MatchKind, userIds: string[]): Promise<void> {
    const today = dayName();
    const firsts = await Promise.all(
      userIds.map(async (userId) => {
        let isFirst = false;
        await update<Profile>(this.db, profileKey(userId), (p) => {
          isFirst = p !== null && p.playDay !== today;
          return isFirst ? { ...p!, playDay: today } : null;
        }).catch(() => (isFirst = false));
        return isFirst;
      })
    );
    await this.days.add({ started: kind, players: firsts.filter(Boolean).length });
  }

  rename(userId: string, displayName: string): Promise<Profile | null> {
    return update<Profile>(this.db, profileKey(userId), (p) => p && seen({ ...p, displayName, nameChosen: true }));
  }

  /** Players whose name starts like this. A name is listed from the first visit after it was chosen. */
  async find(name: string, limit = 20): Promise<Profile[]> {
    return (await this.db.queryIndex<Profile>(PLAYERS, { prefix: searchName(name), limit })).items;
  }

  /** Everybody who was here since players are listed, up to `most`. */
  async all(most: number): Promise<Profile[]> {
    const found: Profile[] = [];
    let after: string | undefined;
    do {
      const page: Page<Profile> = await this.db.queryIndex<Profile>(PLAYERS, { after });
      found.push(...page.items);
      after = page.next;
    } while (after && found.length < most);
    return found;
  }

  /** The player read it. A newer one stays. */
  async closeMessage(userId: string, id: string): Promise<void> {
    await update<Profile>(this.db, profileKey(userId), (p) => (p?.told?.id === id ? { ...p, told: undefined } : null));
  }

  /** From now on, no session that exists today counts. */
  async signOutEverywhere(userId: string): Promise<void> {
    await update<Profile>(this.db, profileKey(userId), (p) => p && { ...p, signedOutAt: Date.now() });
  }

  /** On the dev site: the role this person has on the real one. */
  async learnRole(userId: string, post: Pick<StaffPost, 'role' | 'login'> | null): Promise<void> {
    await update<Profile>(this.db, profileKey(userId), (p) => {
      if (!p || (!post && !p.staff)) return null;
      return { ...p, staff: post ? { ...post, since: Date.now(), by: '' } : undefined };
    });
  }

  updatePreferences(userId: string, patch: Partial<UserPreferences>): Promise<Profile | null> {
    return update<Profile>(this.db, profileKey(userId), (p) =>
      p && seen({ ...p, preferences: { ...p.preferences, ...validPreferences(patch) } })
    );
  }

  /** Counts a finished friendly match. */
  async recordCasual(
    userId: string,
    won: boolean,
    { left = false, rate }: { left?: boolean; rate?: (before: Skill | undefined) => Skill } = {}
  ): Promise<void> {
    await update<Profile>(this.db, profileKey(userId), (p) => {
      if (!p || p.deleteAt !== undefined) return null;
      const { played, wins, losses } = p.stats;
      const leftBefore = p.stats.left ?? 0;
      return seen({
        ...p,
        stats: {
          played: played + 1,
          wins: wins + (won ? 1 : 0),
          losses: losses + (won ? 0 : 1),
          ...(leftBefore + Number(left) > 0 && { left: leftBefore + Number(left) }),
        },
        ...(rate && { quickSkill: rate(p.quickSkill) }),
      });
    });
  }

  // --- Signing in ---

  private owner({ method, subject }: Identity): Promise<IdentityItem | null> {
    return this.db.get<IdentityItem>(identityKey({ method, subject }));
  }

  /**
   * The account of this identity. If there is none, the guest becomes that account and keeps their id,
   * settings and results; without a guest a new one is made.
   */
  signIn(identity: Identity, guestId?: string): Promise<string> {
    return retry(async () => {
      const owner = await this.owner(identity);
      if (!owner) {
        if (guestId && (await this.link(guestId, identity)) === 'linked') return guestId;
        const { profile, writes } = await this.withBans(withIdentity(newProfile(randomUUID()), identity), identity);
        const isDone = await this.db.write(
          { put: profile, expect: 'new' },
          { put: { ...identityKey(identity), userId: profile.userId } as IdentityItem, expect: 'new' },
          ...writes
        );
        return isDone ? profile.userId : undefined;
      }
      const profile = await this.get(owner.userId);
      if (!profile || (profile.deleteAt !== undefined && profile.deleteAt <= Date.now())) {
        // Too late to undo: finish the deletion, then start fresh
        if (profile) await this.remove(profile.userId);
        await this.db.write({ remove: owner, expect: owner.v! });
        return undefined;
      }
      const { deleteAt: _undone, gpk: _gpk, gsk: _gsk, ...kept } = profile;
      return (await this.db.write({ put: withIdentity(kept, identity), expect: profile.v! })) ? profile.userId : undefined;
    });
  }

  /**
   * Adds a sign-in method. If it belongs to another account it moves only when that account was never used;
   * accounts are never merged, and two with the same email address stay two.
   */
  link(userId: string, identity: Identity): Promise<'linked' | 'USED_BY_OTHER' | 'INVALID'> {
    return retry(async () => {
      const [me, owner] = await Promise.all([this.get(userId), this.owner(identity)]);
      if (!me || me.deleteAt !== undefined) return 'INVALID';
      if (owner?.userId === userId) return 'linked';
      if (me.methods.some((m) => m.method === identity.method)) return 'INVALID'; // one of each kind
      const banned = await this.withBans(withIdentity(me, identity), identity);
      const writes: Write[] = [
        { put: banned.profile, expect: me.v! },
        { put: { ...identityKey(identity), userId } as IdentityItem, expect: owner?.v ?? 'new' },
        ...banned.writes,
      ];
      const other = owner && (await this.get(owner.userId));
      if (other) {
        const unused = await this.unused(other);
        if (!unused) return 'USED_BY_OTHER';
        const rest = withoutMethod(other, identity.method);
        writes.push(rest.methods.length > 0 ? { put: rest, expect: other.v! } : { remove: other, expect: other.v! }, ...unused);
      }
      return (await this.db.write(...writes)) ? 'linked' : undefined;
    });
  }

  /**
   * Null if the account played, is in a season or has anything else of its own. Otherwise the checks that
   * it is still so at the moment of writing.
   */
  private async unused({ userId, stats, deleteAt, bannedUntil, mutedUntil, staff }: Profile): Promise<Write[] | null> {
    const pk = userPk(userId);
    const { items } = await this.db.query(pk, { limit: 3 });
    const isClean = items.every((i) => i.sk === 'PROFILE' || i.sk === 'LEAGUES');
    if (bannedUntil || mutedUntil || staff) return null;
    if (stats.played > 0 || deleteAt !== undefined || !isClean || (await this.leagues.hasAny(userId))) return null;
    const leagues = items.find((i) => i.sk === 'LEAGUES');
    return [
      { check: { pk, sk: 'LEAGUES' }, expect: leagues?.v ?? 'new' },
      { check: { pk, sk: 'RANKED' }, expect: 'new' },
      { check: { pk, sk: 'ACTIVE' }, expect: 'new' },
    ];
  }

  /** Notes the penalties of `profile` for these of its logins. A username is no person: somebody else may take it next. */
  private async keepBans(profile: Profile, logins: LinkedMethod[]): Promise<Write[]> {
    const now = Date.now();
    const running = (until: number | undefined) => ((until ?? 0) > now ? until : undefined);
    const ranked = await this.db.get<Standing>(standingKey(profile.userId));
    const bans = {
      bannedUntil: running(profile.bannedUntil),
      mutedUntil: running(profile.mutedUntil),
      rankedUntil: running(ranked?.bannedUntil),
    };
    const last = Math.max(...Object.values(bans).map((until) => until ?? 0));
    if (last === 0) return [];
    return logins
      .filter((m) => m.method !== 'password')
      .map((m): { put: KeptBans } => ({ put: { ...bansKey(m), ...bans, ttl: inSeconds(last) } }));
  }

  /** Gives the account what `keepBans` noted for this login, and the writes that belong to it. */
  private async withBans(profile: Profile, login: Identity): Promise<{ profile: Profile; writes: Write[] }> {
    const kept = await this.db.get<KeptBans>(bansKey(login));
    if (!kept) return { profile, writes: [] };
    const writes: Write[] = [{ remove: bansKey(login), expect: kept.v! }];
    if (kept.rankedUntil) {
      const standing = await this.db.get<Standing>(standingKey(profile.userId));
      const next = standing ?? newStanding(profile.userId);
      writes.push({ put: { ...next, bannedUntil: later(next.bannedUntil, kept.rankedUntil)! } as Standing, expect: standing?.v ?? 'new' });
    }
    const bannedUntil = later(profile.bannedUntil, kept.bannedUntil);
    return { profile: { ...profile, bannedUntil, mutedUntil: later(profile.mutedUntil, kept.mutedUntil) }, writes };
  }

  unlink(userId: string, method: SignInMethod): Promise<'unlinked' | 'NOT_FOUND' | 'LAST_METHOD'> {
    return retry(async () => {
      const profile = await this.get(userId);
      const linked = profile?.methods.find((m) => m.method === method);
      if (!profile || !linked) return 'NOT_FOUND';
      if (profile.methods.length === 1) return 'LAST_METHOD';
      const [rest, ...more] = profile.methods.filter((m) => m !== linked);
      // An email alone signs nobody in: it only stands behind a password
      if (rest.method === 'email' && more.length === 0) return 'LAST_METHOD';
      // Forgetting the password would then lose the account
      if (rest.method === 'password' && more.length === 0 && !(await this.passwordOf(rest.subject))?.recovery) return 'LAST_METHOD';
      const isDone = await this.db.write(
        { put: withoutMethod(profile, method), expect: profile.v! },
        { remove: identityKey(linked) },
        ...(await this.keepBans(profile, [linked]))
      );
      return isDone ? 'unlinked' : undefined;
    });
  }

  /** Puts another address in place of the one the account has, and returns that one. The new one is confirmed already. */
  changeEmail(userId: string, email: string): Promise<{ was: string } | 'NOT_FOUND' | 'USED_BY_OTHER'> {
    const identity: Identity = { method: 'email', subject: email, label: email };
    return retry(async () => {
      const [me, owner] = await Promise.all([this.get(userId), this.owner(identity)]);
      const old = me?.methods.find((m) => m.method === 'email');
      if (!me || me.deleteAt !== undefined || !old) return 'NOT_FOUND';
      if (owner) return owner.userId === userId ? { was: email } : 'USED_BY_OTHER';
      const { profile, writes } = await this.withBans(withIdentity(me, identity), identity);
      const isDone = await this.db.write(
        { put: profile, expect: me.v! },
        { put: { ...identityKey(identity), userId } as IdentityItem, expect: 'new' },
        { remove: identityKey(old) },
        ...(await this.keepBans(me, [old])),
        ...writes
      );
      return isDone ? { was: old.subject } : undefined;
    });
  }

  // --- Username and password ---

  passwordOf(username: string): Promise<PasswordItem | null> {
    return this.db.get<PasswordItem>(identityKey({ method: 'password', subject: username }));
  }

  /** The username of the account with this email. */
  async usernameBehind(email: string): Promise<string | undefined> {
    const owner = await this.owner({ method: 'email', subject: email, label: email });
    return owner ? (await this.get(owner.userId))?.methods.find((m) => m.method === 'password')?.label : undefined;
  }

  /**
   * Gives the account a username, and the confirmed `email` if there is one, or makes a new account for them.
   * Never touches the account of a taken name or address.
   */
  register(
    identity: Identity,
    secrets: PasswordSecrets,
    userId?: string,
    email?: string | null
  ): Promise<Profile | 'NAME_TAKEN' | 'EMAIL_TAKEN' | 'INVALID'> {
    const mail: Identity | null = email ? { method: 'email', subject: email, label: email } : null;
    return retry(async () => {
      const [me, owner] = await Promise.all([userId ? this.get(userId) : newProfile(randomUUID()), this.owner(identity)]);
      if (owner) return 'NAME_TAKEN';
      if (mail && (await this.owner(mail))) return 'EMAIL_TAKEN';
      if (!me || me.deleteAt !== undefined || me.methods.some((m) => m.method === identity.method)) return 'INVALID';
      const named = withIdentity(me, identity);
      const { profile, writes } = mail ? await this.withBans(withIdentity(named, mail), mail) : { profile: named, writes: [] };
      const isDone = await this.db.write(
        { put: profile, expect: me.v ?? 'new' },
        { put: { ...identityKey(identity), userId: me.userId, ...secrets } as PasswordItem, expect: 'new' },
        ...(mail ? [{ put: { ...identityKey(mail), userId: me.userId } as IdentityItem, expect: 'new' as const }] : []),
        ...writes
      );
      return isDone ? me : undefined;
    });
  }

  /**
   * Signs in after the password or recovery code in `item` was right, and answers when the session starts.
   * With `next` it saves new hashes and ends every session. Null if `item` changed since it was checked.
   */
  usePassword(item: PasswordItem, next?: Partial<PasswordSecrets>): Promise<number | null> {
    return retry(async () => {
      const [current, profile] = await Promise.all([this.db.get(item), this.get(item.userId)]);
      // After reading: a sign-in with the old password that was saved before `next` is then always older
      const now = Date.now();
      if (current?.v !== item.v || !profile || (profile.deleteAt ?? Infinity) <= now) return null;
      const { deleteAt: _undone, gpk: _gpk, gsk: _gsk, ...kept } = profile;
      const isDone = await this.db.write(
        { put: seen(next ? { ...kept, signedOutAt: now } : kept), expect: profile.v! },
        next ? { put: { ...item, ...next } as PasswordItem, expect: item.v! } : { check: item, expect: item.v! }
      );
      if (!isDone) return undefined;
      return next ? now + 1 : now;
    });
  }

  // --- Leaving ---

  /** Members have a week to change their mind. A guest cannot sign in again, so theirs goes at once. */
  async requestDeletion(userId: string): Promise<void> {
    const profile = await this.get(userId);
    if (profile?.methods.length === 0) return this.remove(userId);
    const now = Date.now();
    const deleteAt = now + UNDO_MS;
    await this.db.write({ remove: { pk: TEAM, sk: userId } });
    await update<Profile>(this.db, profileKey(userId), (p) =>
      p && { ...p, staff: undefined, signedOutAt: now, deleteAt, gpk: DELETIONS, gsk: String(deleteAt) }
    );
  }

  /** Deletes the accounts whose week is over. Safe to run on several servers at once. */
  async removeDue(now = Date.now()): Promise<void> {
    const { items } = await this.db.queryIndex<Profile>(DELETIONS, { limit: 50 });
    for (const { userId, deleteAt } of items) {
      // The index can be behind: the player may have come back a moment ago
      if (deleteAt! <= now && ((await this.get(userId))?.deleteAt ?? Infinity) <= now) await this.remove(userId);
    }
  }

  /**
   * Removes everything that says who the player was. Their ranked results stay under an empty account, or
   * the history of the people they played with would no longer add up.
   */
  private async remove(userId: string): Promise<void> {
    await this.leagues.forgetUser(userId);
    await forgetTickets(this.db, userId);
    await retry(async () => {
      const profile = await this.get(userId);
      if (!profile) return true;
      const others = await this.db.query(userPk(userId), { limit: 2 });
      const nobody: Profile = { ...newProfile(userId, 'لاعب محذوف'), createdAt: 0, lastSeenAt: 0, deleteAt: 0, ttl: undefined };
      const isDone = await this.db.write(
        others.items.length > 1 ? { put: nobody, expect: profile.v! } : { remove: profile, expect: profile.v! },
        ...profile.methods.map((m) => ({ remove: identityKey(m) })),
        ...(await this.keepBans(profile, profile.methods))
      );
      return isDone || undefined;
    });
    await forgetInLog(this.db, userId);
    await forgetInReports(this.db, userId);
    await forgetGames(this.db, userId);
    await forgetNetworks(this.db, userId);
  }

  /** Everything stored about the player, for them to download. */
  async export(userId: string): Promise<Record<string, unknown>[]> {
    const items: Item[] = [];
    let after: string | undefined;
    do {
      const page: Page<Item> = await this.db.query(userPk(userId), { after });
      items.push(...page.items);
      after = page.next;
    } while (after);
    const own = items.map(({ pk: _pk, gpk: _gpk, gsk: _gsk, v: _v, ttl: _ttl, followed: _followed, ...rest }: Item & { followed?: true }) => rest);
    return [...own, ...(await gamesFor(this.db, userId)), ...(await networksFor(this.db, userId)), ...(await ticketsFor(this.db, userId))];
  }
}

type OldAccount = Partial<UserAccount> & { earlyBidDefaultOn?: true };

/** Brings the accounts of the old `accounts.json` into the database, once. The file stays as it is. */
export async function importOldAccounts(db: Db, file: string): Promise<void> {
  const marker = { pk: 'IMPORT', sk: 'accounts.json' };
  if (!fs.existsSync(file) || (await db.get(marker))) return;
  let old: Record<string, OldAccount>;
  try {
    old = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, OldAccount>;
  } catch (err) {
    console.error(`[accounts] could not read ${file}, nothing imported`, err);
    return;
  }
  for (const [userId, acc] of Object.entries(old)) {
    if (!acc || typeof acc.userId !== 'string') continue;
    // Discord players used to have their Discord id as account id
    const isDiscord = /^\d{15,22}$/.test(userId);
    const base = newProfile(userId, acc.displayName);
    const profile: Profile = {
      ...base,
      avatarUrl: acc.avatarUrl,
      stats: {
        played: Number(acc.stats?.played) || 0,
        wins: Number(acc.stats?.wins) || 0,
        losses: Number(acc.stats?.losses) || 0,
      },
      preferences: {
        ...base.preferences,
        ...validPreferences(acc.preferences ?? {}),
        // Accounts without this mark still carry the old OFF default
        ...(acc.earlyBidDefaultOn ? {} : { biddingPredetermination: true }),
      },
      methods: isDiscord ? [{ method: 'discord', subject: userId, label: base.displayName }] : [],
      createdAt: acc.createdAt ?? base.createdAt,
    };
    await db.write(
      { put: seen(profile), expect: 'new' },
      ...profile.methods.map((m) => ({ put: { ...identityKey(m), userId } as Item, expect: 'new' as const }))
    );
  }
  await db.write({ put: marker });
}
