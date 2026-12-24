import type { StaffRole } from '@kammelhom/engine';
import type { Accounts } from '../store/accounts.js';
import { inSeconds, type Db, type Item } from '../store/db.js';
import { randomToken, sha256 } from './crypto.js';
import { devIdentity, isDeveloper } from './developers.js';
import { isSignedIn, type Session } from './sessions.js';
import { heldRole, roleInForce, type StaffSignIn } from './staff.js';

/** Who a pass belongs to, as the real site tells the dev site. */
export interface DevPerson {
  /** One of the two. */
  discordId?: string;
  googleId?: string;
  name: string;
  avatarUrl?: string;
  role: StaffRole | null;
  /** When they signed in for the admin page, if that still counts. */
  staffAt?: number;
}

interface PassItem extends Item {
  userId: string;
  /** Start of the session that asked. If the player signs out everywhere, the pass ends too. */
  startedAt: number;
  staff?: StaffSignIn;
  challenge: string;
  endsAt: number;
}

const PASS_MS = 60_000;
const passKey = (code: string) => ({ pk: `PASS#${sha256(code)}`, sk: 'PASS' });

/** Proof that a developer just asked to open the dev site. Made and checked by the real site. */
export class Passes {
  constructor(private db: Db, private accounts: Accounts) {}

  /** The code of a new pass, or null if this is no developer. */
  async create({ user, startedAt, item: { staff } }: Session, challenge: string): Promise<string | null> {
    const profile = await this.accounts.get(user.id);
    if (!profile || !isDeveloper(profile)) return null;
    const code = randomToken();
    const endsAt = Date.now() + PASS_MS;
    const item: PassItem = { ...passKey(code), userId: user.id, startedAt, staff, challenge, endsAt, ttl: inSeconds(endsAt) + 1 };
    await this.db.write({ put: item, expect: 'new' });
    return code;
  }

  /** Uses up the pass, also when the verifier is wrong. */
  async redeem(code: string, verifier: string): Promise<DevPerson | null> {
    const pass = await this.db.get<PassItem>(passKey(code));
    // Of two requests at the same time, only one can remove it
    if (!pass || !(await this.db.write({ remove: passKey(code), expect: pass.v! }))) return null;
    if (pass.endsAt <= Date.now() || sha256(verifier, 'base64url') !== pass.challenge) return null;
    const profile = await this.accounts.get(pass.userId);
    if (!isSignedIn(profile, pass.startedAt) || !isDeveloper(profile)) return null;
    return {
      ...devIdentity(profile),
      name: profile.displayName,
      avatarUrl: profile.avatarUrl,
      role: heldRole(profile) ?? null,
      staffAt: roleInForce(profile, pass.staff) ? pass.staff!.at : undefined,
    };
  }
}
