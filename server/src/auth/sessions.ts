import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Socket } from 'socket.io';

/** Who a connection belongs to. Always decided by the server, never read from a game message. */
export interface SessionUser {
  id: string;
  kind: 'guest' | 'discord';
  /** Verified by Discord; guests choose a name when they join. */
  name?: string;
  avatarUrl?: string;
}

/** The signed-in player behind a socket, set by the connection check in `app.ts`. */
export const userOf = (socket: Socket): SessionUser => socket.data.user as SessionUser;

interface Payload extends SessionUser {
  exp: number;
}

const LIFETIME_MS = { guest: 30 * 86_400_000, discord: 7 * 86_400_000 };

/** Signed, stateless session tokens: `<payload>.<HMAC-SHA256>`. */
export class Sessions {
  constructor(private secret: string) {}

  private sign(body: string): Buffer {
    return createHmac('sha256', this.secret).update(body).digest();
  }

  issue(user: SessionUser, now = Date.now()): string {
    const payload: Payload = { ...user, exp: now + LIFETIME_MS[user.kind] };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${this.sign(body).toString('base64url')}`;
  }

  newGuest(): SessionUser {
    return { id: `guest-${randomUUID()}`, kind: 'guest' };
  }

  verify(token: unknown, now = Date.now()): SessionUser | null {
    if (typeof token !== 'string' || token.length > 2048) return null;
    const [body, signature, extra] = token.split('.');
    if (!body || !signature || extra !== undefined) return null;
    const given = Buffer.from(signature, 'base64url');
    const expected = this.sign(body);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const { exp, ...user } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Payload;
    return exp > now ? user : null;
  }
}
