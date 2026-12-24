const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Riyadh is three hours ahead of UTC all year. */
const RIYADH = 3 * HOUR;

/** The day in Riyadh, as a number. */
export const riyadhDay = (now: number): number => Math.floor((now + RIYADH) / DAY);

export interface Hours {
  from: number;
  to: number;
}

/** "20-24" or "21-2". Empty means always open. */
export function parseHours(text: string): Hours | null {
  if (!text.trim()) return null;
  const [, from, to] = (/^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(text) ?? []).map(Number);
  if (!(from <= 23 && to <= 24 && from !== to)) throw new Error(`RANKED_HOURS must look like 20-24, not "${text}"`);
  return { from, to };
}

/** Null when ranked is open, otherwise when it opens next. */
export function opensAt(hours: Hours | null, now: number): number | null {
  if (!hours) return null;
  const midnight = riyadhDay(now) * DAY - RIYADH;
  const hour = (now - midnight) / HOUR;
  const { from, to } = hours;
  const isOpen = from < to ? hour >= from && hour < to : hour >= from || hour < to;
  if (isOpen) return null;
  return midnight + from * HOUR + (hour < from ? 0 : DAY);
}
