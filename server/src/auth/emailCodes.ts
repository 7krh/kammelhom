import { randomInt } from 'node:crypto';
import type { Mailer } from '../mail/mailer.js';
import { codeMail, type Language } from '../mail/templates.js';
import { inSeconds, update, type Db, type Item, type Key } from '../store/db.js';
import { overLimit } from '../store/limits.js';
import { isSame, keyedHash } from './crypto.js';

const HOUR_MS = 3_600_000;
const CODE_MS = 10 * 60_000;
const TRIES = 5;
/** So nobody can make this server send without end. */
const MAILS_A_DAY = 1000;

interface CodeItem extends Item {
  /** Covers account, address and code together. */
  hash: string;
  tries: number;
}

/**
 * The code belongs to the session's account, which for a guest exists only in that browser. So a code
 * read by someone else is of no use elsewhere, and nobody can use up another player's tries.
 */
const codeKey = (userId: string): Key => ({ pk: `LOGIN#${userId}`, sk: 'CODE' });
const hashOf = (userId: string, email: string, code: string) => keyedHash(`code ${userId} ${email} ${code}`);

/** The address in the form we store, or null. Whether it exists shows when the code arrives. */
export function parseEmail(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 254) return null;
  const email = v.trim().toLowerCase();
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email) ? email : null;
}

export class EmailCodes {
  constructor(private db: Db, private mailer: Mailer) {}

  /** Sends a code. Returns when to try again if there were too many, else null. */
  async send(userId: string, email: string, address: string, lang: Language): Promise<number | null> {
    // name+anything@… is the same mailbox
    const mailbox = email.replace(/\+[^@]*/, '');
    const retryAt =
      (await overLimit(this.db, 'mail-from', address, 20, HOUR_MS)) ??
      (await overLimit(this.db, 'mail-to', mailbox, 5, HOUR_MS)) ??
      (await overLimit(this.db, 'mail-to-day', mailbox, 15, 24 * HOUR_MS));
    if (retryAt) return retryAt;
    const tomorrow = await overLimit(this.db, 'mail-all', 'all', MAILS_A_DAY, 24 * HOUR_MS);
    if (tomorrow) {
      console.error(`[mail] ${MAILS_A_DAY} codes in a day: no more until ${new Date(tomorrow).toISOString()}`);
      return tomorrow;
    }
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const item: CodeItem = {
      ...codeKey(userId),
      hash: hashOf(userId, email, code),
      tries: 0,
      ttl: inSeconds(Date.now() + CODE_MS),
    };
    await this.db.write({ put: item });
    await this.mailer.send({ to: email, ...codeMail(code, lang) }, Date.now() + CODE_MS);
    return null;
  }

  /** Works once. */
  async isRight(userId: string, email: string, code: unknown): Promise<boolean> {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
    // Counted before comparing, so many guesses at once do not get more tries
    const item = await update<CodeItem>(this.db, codeKey(userId), (c) =>
      c && c.tries < TRIES ? { ...c, tries: c.tries + 1 } : null
    );
    if (!item || !isSame(item.hash, hashOf(userId, email, code))) return false;
    return this.db.write({ remove: item, expect: item.v! });
  }
}
