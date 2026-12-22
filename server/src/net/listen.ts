import type { Socket } from 'socket.io';
import { TokenBucket } from './rateLimit.js';

export type Ack = (res: unknown) => void;
/** Turns an untrusted payload into a known shape, or null when it is not valid. */
export type Parser<T> = (raw: unknown) => T | null;
export type Listen = <T>(
  event: string,
  parse: Parser<T>,
  handler: (payload: T, ack: Ack) => void,
  bucket?: 'game' | 'talk' | 'join'
) => void;

const MAX_REJECTED = 150;

/**
 * The only way game events are registered: every message is rate limited, parsed and run inside a
 * try/catch, so a broken or hostile client can neither flood a room nor crash the server.
 */
export function createListener(socket: Socket): Listen {
  const buckets = {
    game: new TokenBucket(30, 10),
    talk: new TokenBucket(6, 1),
    join: new TokenBucket(10, 0.5),
  };
  let rejected = 0;

  return (event, parse, handler, bucket = 'game') => {
    socket.on(event, (...args: unknown[]) => {
      const last = args[args.length - 1];
      const ack: Ack = typeof last === 'function' ? (last as Ack) : () => {};
      const raw = args.length > 0 && typeof args[0] !== 'function' ? args[0] : undefined;

      if (!buckets[bucket].take()) {
        rejected += 1;
        if (rejected > MAX_REJECTED) socket.disconnect(true);
        else ack({ ok: false, error: 'مهلاً! حاول بعد لحظات' });
        return;
      }
      try {
        const payload = parse(raw);
        if (payload === null) ack({ ok: false, error: 'طلب غير صالح' });
        else handler(payload, ack);
      } catch (err) {
        console.error(`[socket] ${event} failed`, err);
        ack({ ok: false, error: 'حدث خطأ غير متوقع' });
      }
    });
  };
}
