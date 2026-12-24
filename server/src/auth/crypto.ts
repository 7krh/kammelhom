import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

/** 256 random bits: impossible to guess. */
export const randomToken = (): string => randomBytes(32).toString('base64url');

/** Whether `v` can be a random token, or a SHA-256 in the same letters. */
export const isToken = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{43}$/.test(v);

export const sha256 = (text: string, encoding: 'hex' | 'base64url' = 'hex'): string =>
  createHash('sha256').update(text).digest(encoding);

/** For short texts like codes and addresses, which could be found by trying them all without the key. */
export const keyedHash = (text: string): string =>
  createHmac('sha256', config.sessionSecret).update(text).digest('hex');

const sealKey = createHmac('sha256', config.sessionSecret).update('seal').digest();
const sealIv = (text: string) => createHmac('sha256', sealKey).update(text).digest().subarray(0, 12);

/** Hides `text` from whoever carries it. The same text always gives the same seal, so it can serve as an id. */
export function seal(text: string): string {
  const iv = sealIv(text);
  const cipher = createCipheriv('aes-256-gcm', sealKey, iv);
  const hidden = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), hidden]).toString('base64url');
}

/** The text of a seal made here, else null. */
export function unseal(sealed: string): string | null {
  try {
    const all = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', sealKey, all.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(all.subarray(12, 28));
    return Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Compares without revealing through its speed how much was right. */
export const isSame = (a: string, b: string): boolean =>
  timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
