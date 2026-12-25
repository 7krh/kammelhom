import type { StaffQuestion } from '../rooms/staffActions.js';
import type { Item } from '../store/db.js';

/** The new start of the one session that goes on when the others of an account end. */
export interface KeptSession {
  from: number;
  to: number;
}

/**
 * What pages and accounts need from the live games. On a game server it is answered right there. On
 * Lambda it goes through a queue, so it also works, a little later, when no game server is up.
 */
export interface LiveSide {
  /** `silent`: how many servers gave no answer in time. */
  ask<T>(question: StaffQuestion): Promise<{ answers: T[]; silent: number }>;
  /** An account changed, or its sessions (or the one from `ended`) are over. The database already knows. */
  changed(userId: string, ended?: number, kept?: KeptSession): Promise<void>;
  /** Staff changed something for the whole site. The database already knows. */
  siteChanged(): Promise<void>;
  /** From the last signs of life, so it never waits for a game server. */
  now(): Promise<LiveNow>;
}

export interface LiveNow {
  /** No game server gave a sign of life lately. */
  offline: boolean;
  /** When one last did. */
  seenAt?: number;
  people: number;
  tables: number;
  /** People waiting for a match. */
  waiting: { ranked: number; quick: number };
}

/** What Lambda puts in the orders queue. One game server takes it and asks all the others. */
export interface LiveOrder {
  /** Runs once: the server first writes a new item at `orderKey(id)`. */
  id: string;
  /** Not carried out after this. Missing for what is still right later. */
  until?: number;
  order:
    | { what: 'ask'; question: StaffQuestion }
    | { what: 'changed'; userId: string; ended?: number; kept?: KeptSession }
    | { what: 'site' };
}

export const orderKey = (id: string) => ({ pk: `ORDER#${id}`, sk: 'ORDER' });
/** Without `answers` the order was taken but is not done. */
export interface OrderItem extends Item {
  answers?: unknown[];
  silent?: number;
}

/** Every game server writes its own item under this `pk`, with its id as `sk`, every `BEAT_MS`. */
export const BEATS = 'LIVE';
export const BEAT_MS = 15_000;
export const OFFLINE_MS = 45_000;
export interface BeatItem extends Item {
  at: number;
  people: number;
  tables: number;
  waiting: LiveNow['waiting'];
}

/** What waits in the jobs queue for the worker. */
export type Job =
  /** `until`: a sign-in code is useless later. */
  | { kind: 'mail'; mail: { to: string; subject: string; text: string; html?: string }; until?: number }
  /** Send waiting problem reports to GitHub. */
  | { kind: 'reports' }
  /** Say on GitHub how often a known crash was reported. */
  | { kind: 'crashCount'; issue: number; count: number }
  /** From a timer: delete accounts whose time is up, send waiting reports, and tell staff about new messages. */
  | { kind: 'chores' };
