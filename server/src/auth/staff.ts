import { STAFF_RANKS, type StaffRole } from '@kammelhom/engine';
import { config } from '../config.js';
import type { LinkedMethod, Profile } from '../store/accounts.js';

/** A sign-in with Discord or Google on the website. Passwords, email codes and the Activity leave none. */
export interface StaffSignIn {
  at: number;
  /** The Discord or Google account that was used, see `loginOf`. */
  login: string;
}

/** A role given in the admin page. It counts only with the login it was given to. */
export interface StaffPost {
  role: Exclude<StaffRole, 'owner'>;
  login: string;
  since: number;
  /** Account id of who gave it. */
  by: string;
}

const STAFF_SESSION_MS = 12 * 3_600_000;

export const loginOf = ({ method, subject }: Pick<LinkedMethod, 'method' | 'subject'>): string => `${method}:${subject}`;

/** The role this account has, whether or not anyone signed in for it now. */
export function heldRole({ methods, staff }: Profile): StaffRole | undefined {
  return methods.some((m) => config.ownerLogins.has(loginOf(m))) ? 'owner' : staff?.role;
}

/** Where they have to sign in for their role to count. */
export function staffMethod({ methods, staff }: Profile): 'discord' | 'google' {
  const login = methods.map(loginOf).find((l) => config.ownerLogins.has(l)) ?? staff?.login;
  return login?.startsWith('google:') ? 'google' : 'discord';
}

/**
 * The role a session may use. The login must be the one the role is tied to: adding another login to
 * the account, with a stolen password for example, is not enough.
 */
export function roleInForce({ methods, staff }: Profile, signIn: StaffSignIn | undefined): StaffRole | null {
  if (!signIn || signIn.at + STAFF_SESSION_MS <= Date.now()) return null;
  if (!methods.some((m) => loginOf(m) === signIn.login)) return null;
  if (config.ownerLogins.has(signIn.login)) return 'owner';
  return staff?.login === signIn.login ? staff.role : null;
}

/** Whether `role` may act on this person. Nobody acts on their own rank or above. */
export const isAbove = (role: StaffRole, about: Profile): boolean => {
  const other = heldRole(about);
  return other === undefined || STAFF_RANKS.indexOf(role) > STAFF_RANKS.indexOf(other);
};
