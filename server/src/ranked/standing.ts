import { userPk } from '../store/accounts.js';
import type { Item, Key } from '../store/db.js';

/** What decides whether somebody may look for a ranked match. */
export interface Standing extends Item {
  partners: string[];
  /** When they left a match, for the last seven days. */
  leaves: number[];
  /** Set by staff. */
  bannedUntil: number;
}

export const standingKey = (userId: string): Key => ({ pk: userPk(userId), sk: 'RANKED' });
export const newStanding = (userId: string): Standing => ({
  ...standingKey(userId),
  partners: [],
  leaves: [],
  bannedUntil: 0,
});
