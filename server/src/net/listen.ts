import { userOf } from '../auth/sessions.js';
import type { Connection } from './connection.js';
import { KeyedBuckets } from './rateLimit.js';

export type Ack = (res: unknown) => void;
/** Turns an untrusted payload into a known shape, or null when it is not valid. */
export type Parser<T> = (raw: unknown) => T | null;
export type Listen = <T>(
  event: string,
  parse: Parser<T>,
  handler: (payload: T, ack: Ack) => void | Promise<void>,
  bucket?: 'game' | 'talk' | 'join' | 'account'
) => void;

const MAX_REJECTED = 150;

/** Shared by all connections of an account, so reconnecting does not refill them. */
export const createLimits = () => ({
  game: new KeyedBuckets(30, 10),
  talk: new KeyedBuckets(6, 1),
  join: new KeyedBuckets(10, 0.5),
  /** Each of these is written to the database. */
  account: new KeyedBuckets(20, 0.5),
});

/**
 * The only way game events are registered: every message is rate limited, parsed and run inside a
 * try/catch, so a broken or hostile client can neither flood a room nor crash the server.
 */
export function createListener(
  socket: Connection,
  limits: ReturnType<typeof createLimits>,
  /** Passes the message to another server if the table runs there, and says whether it did. */
  relay: (event: string, raw: unknown, ack: Ack | null) => boolean
): Listen {
  const userId = userOf(socket).id;
  let rejected = 0;

  return (event, parse, handler, bucket = 'game') => {
    socket.on(event, (...args: unknown[]) => {
      const last = args[args.length - 1];
      const ack: Ack = typeof last === 'function' ? (last as Ack) : () => {};
      const raw = args.length > 0 && typeof args[0] !== 'function' ? args[0] : undefined;

      if (!limits[bucket].take(userId)) {
        rejected += 1;
        if (rejected > MAX_REJECTED) socket.disconnect(true);
        else ack({ ok: false, error: 'مهلاً! حاول بعد لحظات' });
        return;
      }
      const failed = (err: unknown) => {
        console.error(`[socket] ${event} failed`, err);
        ack({ ok: false, error: 'حدث خطأ غير متوقع' });
      };
      try {
        if (relay(event, raw, typeof last === 'function' ? ack : null)) return;
        const payload = parse(raw);
        if (payload === null) ack({ ok: false, error: 'طلب غير صالح' });
        else handler(payload, ack)?.catch(failed);
      } catch (err) {
        failed(err);
      }
    });
  };
}
