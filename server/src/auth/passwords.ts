import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import type { OnlineError, OnlineFailure } from '@kammelhom/engine';
import type { Accounts, PasswordSecrets } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { overLimit } from '../store/limits.js';
import { COMMON_PASSWORDS } from './commonPasswords.js';
import { isSame, keyedHash, sha256 } from './crypto.js';
import { parseEmail, type EmailCodes } from './emailCodes.js';
import type { Language } from '../mail/templates.js';

// --- Hashing ---

/** One of the settings OWASP accepts for scrypt: 16 MB, and about 0.1 s of a full processor. */
const COST = { N: 2 ** 14, r: 8, p: 5 };
/** More sign-ins than this at once are told to come back, so they never pile up. */
const MOST_WAITING = 10;

let last: Promise<unknown> = Promise.resolve();
let waiting = 0;

/** One at a time: the game runs on the same small processor. */
async function derive(password: string, salt: Buffer, { N, r, p }: typeof COST): Promise<Buffer> {
  if (waiting >= MOST_WAITING) throw new Error('too many passwords to check at once');
  waiting++;
  const mine = last.then(
    () =>
      new Promise<Buffer>((done, failed) =>
        // Phones and computers can write the same letter in different ways
        scrypt(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? failed(err) : done(key)))
      )
  );
  last = mine.catch(() => {});
  return mine.finally(() => waiting--);
}

const write = (salt: Buffer, key: Buffer) =>
  ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join(':');

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return write(salt, await derive(password, salt, COST));
}

/** Nobody's password: checking it takes as long as a real one, so the time does not tell which names exist. */
const NOBODY = write(randomBytes(16), randomBytes(32));

export async function isPassword(password: string, stored = NOBODY): Promise<boolean> {
  const [, N, r, p, salt, key] = stored.split(':');
  const found = await derive(password, Buffer.from(salt, 'base64url'), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(found, Buffer.from(key, 'base64url'));
}

// --- What players type ---

/** As typed, or null. Capital and small letters are the same name: `subjectOf`. */
export function parseUsername(v: unknown): string | null {
  const name = typeof v === 'string' ? v.trim() : '';
  return /^[a-z0-9_.]{3,20}$/i.test(name) ? name : null;
}
const subjectOf = (username: string) => username.toLowerCase();

const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= 256;

function mayBePassword(v: unknown, username: string): v is string {
  if (!isText(v)) return false;
  const length = [...v].length;
  const small = v.normalize('NFKC').toLowerCase();
  const isSimple =
    small === username.toLowerCase() ||
    COMMON_PASSWORDS.has(small) ||
    /^(.{1,4}?)\1+$/u.test(small) || // 11111111, 12341234
    '01234567890123456789'.includes(small) ||
    '98765432109876543210'.includes(small);
  return length >= 8 && length <= 128 && !isSimple;
}

/** No I, L, O or U: they are easy to mix up with others. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 16 letters of 5 bits each: 80 bits. */
const newRecoveryCode = () =>
  Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(32)]).join('')).join('-');

/** Too long to find by trying, so a fast hash is enough. */
const recoveryHash = (code: string) =>
  sha256(code.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, ''));

// --- Accounts with a username ---

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export interface SignedIn {
  ok: true;
  userId: string;
  username: string;
  /** For the session that starts now. */
  startedAt: number;
}
/** `recoveryCode` only where no email stands behind the account. */
type WithCode = SignedIn & { recoveryCode?: string };
type CodeSent = { ok: true; sent: true };

/** Who asks: the account of the session, their address on the internet and their language. */
export interface Asker {
  sessionUserId: string;
  address: string;
  lang: Language;
}

const failure = (code: OnlineError, retryAt?: number): OnlineFailure => ({ ok: false, code, retryAt });

/** What a browser keeps after signing in, so that strangers cannot use up its tries. */
export const knownMark = (username: string): string => keyedHash(`known ${subjectOf(username)}`);

export class Passwords {
  /** Without `codes` this server sends no mail, and a recovery code replaces the email. */
  constructor(private db: Db, private accounts: Accounts, private codes: EmailCodes | null) {}

  private async newSecrets(password: string): Promise<PasswordSecrets & { code: string }> {
    const code = newRecoveryCode();
    return { code, password: await hashPassword(password), recovery: recoveryHash(code) };
  }

  /**
   * Adds a username to the account `userId`, or makes a new account. Asked twice when an email has to be
   * confirmed: first without its code, which sends it, then with it.
   */
  async register(body: Record<string, unknown>, asker: Asker, userId?: string): Promise<WithCode | CodeSent | OnlineFailure> {
    const { address } = asker;
    const username = parseUsername(body.username);
    if (!username || !mayBePassword(body.password, username)) return failure('INVALID');
    const triedAt = await overLimit(this.db, 'register-try', address, 60, HOUR_MS);
    if (triedAt) return failure('LIMIT', triedAt);
    const subject = subjectOf(username);
    if (await this.accounts.passwordOf(subject)) return failure('NAME_TAKEN');

    const hasEmail = userId !== undefined && (await this.accounts.get(userId))?.methods.some((m) => m.method === 'email');
    let email: string | null = null;
    if (this.codes && !hasEmail) {
      email = parseEmail(body.email);
      if (!email) return failure('INVALID_EMAIL');
      if (body.code === undefined) return this.sendCode(email, asker);
      if (!(await this.codes.isRight(asker.sessionUserId, email, body.code))) return failure('WRONG_CODE');
    }

    const retryAt =
      (await overLimit(this.db, 'register', address, 10, HOUR_MS)) ??
      (await overLimit(this.db, 'register-day', address, 30, 24 * HOUR_MS));
    if (retryAt) return failure('LIMIT', retryAt);
    const { code, ...secrets } = await this.newSecrets(body.password);
    const isRecoverable = email !== null || hasEmail;
    if (isRecoverable) secrets.recovery = '';
    const result = await this.accounts.register({ method: 'password', subject, label: username }, secrets, userId, email);
    if (typeof result === 'string') return failure(result);
    return { ok: true, userId: result.userId, username, startedAt: Date.now(), ...(!isRecoverable && { recoveryCode: code }) };
  }

  /** Never says whether an account with this address exists. */
  private async sendCode(email: string, { sessionUserId, address, lang }: Asker): Promise<CodeSent | OnlineFailure> {
    const retryAt = await this.codes!.send(sessionUserId, email, address, lang);
    return retryAt ? failure('LIMIT', retryAt) : { ok: true, sent: true };
  }

  /** `known`: the mark this browser brought. */
  async login(body: Record<string, unknown>, address: string, known?: string): Promise<SignedIn | OnlineFailure> {
    const username = parseUsername(body.username);
    if (!username || !isText(body.password)) return failure('INVALID');
    const subject = subjectOf(username);
    const isKnown = known !== undefined && isSame(known, knownMark(username));
    // Counted before looking, for names that do not exist too
    const retryAt =
      (await overLimit(this.db, 'login-from', address, 60, HOUR_MS)) ??
      (await overLimit(this.db, isKnown ? 'login-known' : 'login-name', subject, 10, 15 * MINUTE_MS));
    if (retryAt) return failure('LIMIT', retryAt);
    const item = await this.accounts.passwordOf(subject);
    const isRight = await isPassword(body.password, item?.password);
    const startedAt = item && isRight && (await this.accounts.usePassword(item));
    return startedAt ? { ok: true, userId: item.userId, username, startedAt } : failure('WRONG_PASSWORD');
  }

  /** Needs no limit for the name: the code cannot be guessed. So this way in stays open whatever strangers do. */
  async reset(body: Record<string, unknown>, address: string): Promise<WithCode | OnlineFailure> {
    const username = parseUsername(body.username);
    if (!username || !isText(body.recoveryCode) || !mayBePassword(body.password, username)) return failure('INVALID');
    const retryAt = await overLimit(this.db, 'reset-from', address, 20, HOUR_MS);
    if (retryAt) return failure('LIMIT', retryAt);
    const item = await this.accounts.passwordOf(subjectOf(username));
    const isRight = isSame(recoveryHash(body.recoveryCode), item?.recovery ?? '');
    if (!item || !isRight) return failure('WRONG_CODE');
    const { code, ...secrets } = await this.newSecrets(body.password);
    const startedAt = await this.accounts.usePassword(item, secrets);
    // Null: the code was used a moment ago
    return startedAt ? { ok: true, userId: item.userId, username, startedAt, recoveryCode: code } : failure('WRONG_CODE');
  }

  /** A new password with a code sent to the account's email. Asked twice, like `register`. */
  async resetByEmail(body: Record<string, unknown>, asker: Asker): Promise<SignedIn | CodeSent | OnlineFailure> {
    const email = parseEmail(body.email);
    if (!this.codes || !email) return failure('INVALID_EMAIL');
    if (!mayBePassword(body.password, '')) return failure('INVALID');
    if (body.code === undefined) return this.sendCode(email, asker);
    if (!(await this.codes.isRight(asker.sessionUserId, email, body.code))) return failure('WRONG_CODE');
    const username = await this.accounts.usernameBehind(email);
    const item = username && (await this.accounts.passwordOf(subjectOf(username)));
    if (!item) return failure('NO_USERNAME');
    const startedAt = await this.accounts.usePassword(item, { password: await hashPassword(body.password) });
    return startedAt ? { ok: true, userId: item.userId, username, startedAt } : failure('WRONG_CODE');
  }

  async change(body: Record<string, unknown>, userId: string): Promise<SignedIn | OnlineFailure> {
    const username = (await this.accounts.get(userId))?.methods.find((m) => m.method === 'password')?.label;
    if (!username) return failure('NOT_FOUND');
    if (!isText(body.password) || !mayBePassword(body.newPassword, username)) return failure('INVALID');
    const retryAt = await overLimit(this.db, 'password-change', userId, 10, 15 * MINUTE_MS);
    if (retryAt) return failure('LIMIT', retryAt);
    const item = await this.accounts.passwordOf(subjectOf(username));
    if (!(await isPassword(body.password, item?.password)) || !item) return failure('WRONG_PASSWORD');
    const startedAt = await this.accounts.usePassword(item, { password: await hashPassword(body.newPassword) });
    return startedAt ? { ok: true, userId, username, startedAt } : failure('WRONG_PASSWORD');
  }
}
