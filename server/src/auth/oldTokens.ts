import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { isSame } from './crypto.js';

/**
 * Until December 2026 guests had a signed token in their browser: `<payload>.<HMAC-SHA256>`, good for 30
 * days. Reads the guest's id from one, so they keep their account. Can go in February 2027.
 */
export function guestOfOldToken(token: unknown, now = Date.now()): string | null {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  if (!isSame(signature, expected)) return null;
  const { id, kind, exp } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown>;
  return kind === 'guest' && typeof id === 'string' && Number(exp) > now ? id : null;
}
