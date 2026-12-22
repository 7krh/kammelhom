import type { League, NewLeague } from '@kammelhom/engine';
import { cleanText, parseSettings } from '../net/parse.js';
import type { Parser } from '../net/listen.js';

export const DAY_MS = 86_400_000;

/** Every limit on the seasons players make. */
export const LIMITS = {
  name: { min: 2, max: 30 },
  lengthMs: { min: DAY_MS, max: 366 * DAY_MS },
  startsAheadMs: 90 * DAY_MS,
  /** So "today" may be the start of the day. */
  startsAgoMs: DAY_MS,
  points: { win: [1, 10], loss: [-10, 10], kabootBonus: [0, 10] },
  members: { min: 4, max: 64 },
  /** Per player, seasons that have not ended. Their own count as joined too. */
  owned: 5,
  joined: 20,
  /** Per player, everything still stored: also ended seasons and those they left. */
  kept: 60,
  /** A match that began in time still counts when it ends this long after the season. */
  graceMs: 3 * 3_600_000,
  /** How long an ended season can still be read. */
  keptMs: 90 * DAY_MS,
  lastMatches: 20,
} as const;

/** The player's clock may be a little off. */
const CLOCK_MS = 5 * 60_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Too long is refused, not cut, and a name needs something one can see. */
export const parseName: Parser<string> = (v) => {
  const name = cleanText(v, LIMITS.name.max + 1);
  const visible = name.match(/[\p{L}\p{N}\p{P}\p{S}]/gu)?.length ?? 0;
  return visible >= LIMITS.name.min && name.length <= LIMITS.name.max ? name : null;
};

const isLength = (ms: number) => ms >= LIMITS.lengthMs.min && ms <= LIMITS.lengthMs.max;

const parsePoints: Parser<League['points']> = (v) => {
  if (!isObject(v)) return null;
  const { win, loss, kabootBonus } = v;
  const { points } = LIMITS;
  if (!within(win, ...points.win) || !within(loss, ...points.loss) || !within(kabootBonus, ...points.kabootBonus)) return null;
  return loss < win ? { win, loss, kabootBonus } : null;
};

export const parseNewLeague: Parser<NewLeague> = (v) => {
  if (!isObject(v) || !isObject(v.rules)) return null;
  const { startsAt, endsAt, maxMembers } = v;
  const name = parseName(v.name);
  const points = parsePoints(v.points);
  const { ruleMode, turnTimeoutSec, targetScore } = parseSettings(v.rules) ?? {};
  if (!name || !points || !ruleMode || turnTimeoutSec === undefined) return null;
  // `parseSettings` moves a wrong score to the nearest allowed one. Here it is refused
  if (targetScore === undefined || targetScore !== v.rules.targetScore) return null;
  if (!within(maxMembers, LIMITS.members.min, LIMITS.members.max)) return null;

  const now = Date.now();
  if (!isTime(startsAt) || !isTime(endsAt) || !isLength(endsAt - startsAt) || endsAt <= now) return null;
  if (startsAt < now - LIMITS.startsAgoMs - CLOCK_MS || startsAt > now + LIMITS.startsAheadMs + CLOCK_MS) return null;
  return { name, startsAt, endsAt, rules: { ruleMode, turnTimeoutSec, targetScore }, points, maxMembers };
};

/** "Now" ends the season at once. */
export function parseEnd(v: unknown, startsAt: number): number | null {
  const now = Date.now();
  if (!isTime(v) || v < now - CLOCK_MS) return null;
  const endsAt = Math.max(v, now);
  return isLength(endsAt - startsAt) ? endsAt : null;
}
