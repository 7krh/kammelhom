import { useSyncExternalStore } from 'react';
import { isLiveResting } from '../net/resting';

/**
 * The same API has two doors: Lambda, which is always there but can be full, and the game server, which has
 * room but is sometimes down. This tries them in turn, and never sends twice what must happen only once.
 */
const DOORS = ['', '/server'] as const;
export type Door = (typeof DOORS)[number];

/** Before each new try: between half of it and all of it, so not everyone comes back at the same moment. */
const PAUSES_MS = [400, 1200, 2500, 4000];
const GIVE_UP_MS = 20_000;
/** API Gateway says 503 at once when Lambda is full, but also after waiting in vain for an answer. */
const AT_ONCE_MS = 3000;
/** A door that broke is not the first choice for this long. */
const BROKEN_MS = 30_000;
const BUSY_AFTER_MS = 1000;

const GATEWAY = new Set([429, 500, 502, 503, 504]);
const REFUSED = new Set(['Too Many Requests', 'Service Unavailable']);

/** `answer`: from our own code. `refused`: it surely never got there. `unclear`: it may have been carried out. */
async function judge(res: Response, tookMs: number): Promise<'answer' | 'refused' | 'unclear'> {
  if (!GATEWAY.has(res.status)) return 'answer';
  let body: { code?: unknown; message?: unknown } | null = null;
  try {
    body = await res.clone().json();
  } catch {
    // a page of CloudFront, or an answer that was cut off
  }
  if (typeof body?.code === 'string') return 'answer';
  if (!REFUSED.has(body?.message as string)) return 'unclear';
  return res.status === 429 || (res.status === 503 && tookMs < AT_ONCE_MS) ? 'refused' : 'unclear';
}

const BROKEN_KEY = 'kammelhom_broken_doors';
/** Until when each door is not the first choice. Kept over a reload, which is what "try again" often is. */
function brokenDoors(): Partial<Record<Door, number>> {
  try {
    return JSON.parse(sessionStorage.getItem(BROKEN_KEY) ?? '{}');
  } catch {
    return {};
  }
}
function markBroken(door: Door): void {
  try {
    sessionStorage.setItem(BROKEN_KEY, JSON.stringify({ ...brokenDoors(), [door]: Date.now() + BROKEN_MS }));
  } catch {
    // only a hint
  }
}
const isGood = (door: Door): boolean => !(door === '/server' && isLiveResting()) && (brokenDoors()[door] ?? 0) < Date.now();

/**
 * Whether asking twice does no harm. Of all requests that change something, only the first one of every page may:
 * a session goes on with either answer, and at worst an empty guest is left over, which expires.
 */
export const isHarmless = (method: string, path: string): boolean => method === 'GET' || (method === 'POST' && path === '/session');

/** Asks through one door, then the other. Throws only when there was no answer at all. */
export async function throughDoors(mayAskTwice: boolean, ask: (door: Door) => Promise<Response>): Promise<{ res: Response; door: Door }> {
  const startedAt = Date.now();
  let door = DOORS.find(isGood) ?? '';
  let stopWaiting: (() => void) | undefined;
  try {
    for (let tries = 0; ; tries++) {
      const askedAt = Date.now();
      let res: Response | undefined;
      let error: unknown;
      try {
        res = await ask(door);
      } catch (err) {
        error = err;
      }
      const verdict = res ? await judge(res, Date.now() - askedAt) : 'unclear';
      if (res && verdict === 'answer') return { res, door };
      if (res && verdict === 'unclear') markBroken(door);
      const mayRepeat = mayAskTwice || verdict === 'refused';
      if (!mayRepeat || tries === PAUSES_MS.length || Date.now() - startedAt > GIVE_UP_MS) {
        if (res) return { res, door };
        throw error;
      }
      stopWaiting ??= startWaiting(startedAt);
      await new Promise((ok) => setTimeout(ok, PAUSES_MS[tries] * (0.5 + Math.random() / 2)));
      const other = door === '' ? '/server' : '';
      if (isGood(other) || !isGood(door)) door = other;
    }
  } finally {
    stopWaiting?.();
  }
}

// --- The line that says it is busy ---

let waiting = 0;
const listeners = new Set<() => void>();
function change(by: number): void {
  waiting += by;
  listeners.forEach((l) => l());
}

/** Shows only once a request took this long. Returns how to stop. */
function startWaiting(startedAt: number): () => void {
  let counted = false;
  const timer = setTimeout(() => {
    counted = true;
    change(1);
  }, startedAt + BUSY_AFTER_MS - Date.now());
  return () => {
    clearTimeout(timer);
    if (counted) change(-1);
  };
}

export const isBusy = (): boolean => waiting > 0;
export const useBusy = (): boolean =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isBusy
  );
