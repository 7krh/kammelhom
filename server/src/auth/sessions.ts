import type { SignInMethod, StaffRole } from '@kammelhom/engine';
import { inBackground } from '../net/background.js';
import type { Accounts, Profile } from '../store/accounts.js';
import { inSeconds, update, type Db, type Item, type Key } from '../store/db.js';
import { randomToken, sha256 } from './crypto.js';
import { heldRole, roleInForce, staffMethod, type StaffSignIn } from './staff.js';

/** Who a connection belongs to. Always decided by the server, never read from a game message. */
export interface SessionUser {
  id: string;
  kind: 'guest' | 'member';
  /** Missing for guests who picked no name: the game sends one when they join. */
  name?: string;
  avatarUrl?: string;
  /** Set by an admin: no table with other people, or no chat, before this time. */
  bannedUntil?: number;
  mutedUntil?: number;
}

interface SessionItem extends Item {
  userId: string;
  /** How a member signed in. */
  method?: SignInMethod;
  /** When the player signed in. Stays the same when the token is replaced. */
  startedAt: number;
  /** On the dev site: started with a pass from the real site. */
  viaPass?: true;
  /** Signed in with Discord or Google on the website. */
  staff?: StaffSignIn;
  createdAt: number;
  /** The token before this one. It ends once this one is used, so a lost answer locks nobody out. */
  replaces?: string;
}

export interface Session {
  user: SessionUser;
  /** Only with a sign-in that is recent enough, and with the login of the role. */
  role: StaffRole | null;
  /** For everybody who has a role, in force or not: where they sign in for it. */
  staffMethod?: 'discord' | 'google';
  startedAt: number;
  /** Only for sessions from a pass: when the developer must bring a new one. */
  endsAt?: number;
  item: SessionItem;
}

/** The signed-in player behind a socket, set by the connection check in `app.ts`. */
export const userOf = (socket: { data: { user: SessionUser } }): SessionUser => socket.data.user;

const DAY_MS = 86_400_000;
const GUEST_UNUSED_MS = 30 * DAY_MS;
const MEMBER_UNUSED_MS = 14 * DAY_MS;
const MEMBER_LONGEST_MS = 30 * DAY_MS;
const PASS_LONGEST_MS = DAY_MS / 2;
const RENEW_AFTER_MS = DAY_MS;
const GRACE_MS = 60_000;

const sessionKey = (hash: string): Key => ({ pk: `SESSION#${hash}`, sk: 'SESSION' });

/** Whether a session that started at `startedAt` still counts for this account. */
export const isSignedIn = (profile: Profile | null, startedAt: number): profile is Profile =>
  profile !== null && profile.deleteAt === undefined && startedAt > (profile.signedOutAt ?? 0);

export const isBanned = (user: SessionUser): boolean => (user.bannedUntil ?? 0) > Date.now();
export const isMuted = (user: SessionUser): boolean => (user.mutedUntil ?? 0) > Date.now();

export function sessionUser(profile: Profile): SessionUser {
  const isMember = profile.methods.length > 0;
  return {
    id: profile.userId,
    kind: isMember ? 'member' : 'guest',
    name: isMember || profile.nameChosen ? profile.displayName : undefined,
    avatarUrl: profile.avatarUrl,
    bannedUntil: profile.bannedUntil,
    mutedUntil: profile.mutedUntil,
  };
}

/** Random tokens. The database holds only their SHA-256, so reading it signs nobody in. */
export class Sessions {
  constructor(private db: Db, private accounts: Accounts) {}

  /** A new session after a sign-in, or for a guest. Returns its token. */
  start(userId: string, method?: SignInMethod, viaPass?: true, startedAt = Date.now(), staff?: StaffSignIn): Promise<string> {
    return this.save({ userId, method, viaPass, startedAt, staff });
  }

  /** Keeps this session when all others end. Its token stays, for the Activity, which cannot get a new one. */
  async restart({ item }: Session, startedAt: number): Promise<void> {
    await update<SessionItem>(this.db, { pk: item.pk, sk: item.sk }, (s) => s && { ...s, startedAt });
  }

  private async save(session: Pick<SessionItem, 'userId' | 'method' | 'viaPass' | 'startedAt' | 'staff' | 'replaces'>): Promise<string> {
    const token = randomToken();
    const now = Date.now();
    const ends = session.method
      ? Math.min(now + MEMBER_UNUSED_MS, session.startedAt + (session.viaPass ? PASS_LONGEST_MS : MEMBER_LONGEST_MS))
      : now + GUEST_UNUSED_MS;
    const item: SessionItem = { ...sessionKey(sha256(token)), ...session, createdAt: now, ttl: inSeconds(ends) };
    await this.db.write({ put: item, expect: 'new' });
    return token;
  }

  async verify(token: unknown): Promise<Session | null> {
    if (typeof token !== 'string' || token.length !== 43) return null;
    const item = await this.db.get<SessionItem>(sessionKey(sha256(token)));
    if (!item) return null;
    const endsAt = item.viaPass && item.startedAt + PASS_LONGEST_MS;
    if (endsAt && endsAt <= Date.now()) return null;
    const profile = await this.accounts.get(item.userId);
    if (!isSignedIn(profile, item.startedAt)) return null;
    if (item.replaces) {
      inBackground(this.endReplaced(item, item.replaces), 'session');
    }
    return {
      user: sessionUser(profile),
      role: roleInForce(profile, item.staff),
      staffMethod: heldRole(profile) && staffMethod(profile),
      startedAt: item.startedAt,
      endsAt,
      item,
    };
  }

  /** A new token for a session whose token is more than a day old, else null. */
  async renew({ item }: Session): Promise<string | null> {
    if (Date.now() - item.createdAt < RENEW_AFTER_MS) return null;
    const { userId, method, viaPass, startedAt, staff, pk } = item;
    return this.save({ userId, method, viaPass, startedAt, staff, replaces: pk.slice('SESSION#'.length) });
  }

  private async endReplaced({ replaces: _done, ...item }: SessionItem, hash: string): Promise<void> {
    const old = await this.db.get<SessionItem>(sessionKey(hash));
    const ttl = inSeconds(Date.now() + GRACE_MS);
    await this.db.write(
      { put: item, expect: item.v! },
      ...(old ? [{ put: { ...old, ttl: Math.min(old.ttl!, ttl) }, expect: old.v! }] : [])
    );
  }

  async end({ item }: Session): Promise<void> {
    await this.db.write({ remove: item }, ...(item.replaces ? [{ remove: sessionKey(item.replaces) }] : []));
  }
}
