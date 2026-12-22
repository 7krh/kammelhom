import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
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

/** Compares without revealing through its speed how much was right. */
export const isSame = (a: string, b: string): boolean =>
  timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
