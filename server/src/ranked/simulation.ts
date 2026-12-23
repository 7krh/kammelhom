import { findTables, type Four, type Waiting } from './matchmaker.js';
import { afterMatch, newRating, type Rating } from './points.js';
import { rate, winChance, type Skill } from './rating.js';

/**
 * Plays ranked with made-up people, but with the real matchmaker and rating. It answers what cannot be
 * tested with a few accounts: how long people wait, how fair the tables are, and whether good players
 * end up on top. Used by `npm run sim:ranked` and by a small test.
 */
interface Person extends Rating {
  userId: string;
  /** True skill, in rating points. */
  skill: number;
  partners: string[];
}

/** The same seed gives the same numbers (mulberry32). */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const SKILL_SPREAD = 200;
/** Swapping your partner for one who is a spread better takes you from 50% to 60%. */
const LUCK = SKILL_SPREAD / Math.log(0.6 / 0.4);

/** Someone leaves in this many matches: they lose, and their partner's loss does not count. */
const LEAVE_SHARE = 0.05;

const bell = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

const people = (count: number, random: () => number): Person[] =>
  Array.from({ length: count }, (_, i) => ({
    ...newRating(),
    userId: String(i),
    skill: 1000 + SKILL_SPREAD * bell(random),
    partners: [],
  }));

function play([a1, b1, a2, b2]: Person[], random: () => number): void {
  const lead = a1.skill + a2.skill - b1.skill - b2.skill;
  const aWins = random() < 1 / (1 + Math.exp(-lead / LUCK));
  const results: [Person, Skill, boolean][] = [
    [a1, rate(a1, a2, [b1, b2], aWins), aWins],
    [a2, rate(a2, a1, [b1, b2], aWins), aWins],
    [b1, rate(b1, b2, [a1, a2], !aWins), !aWins],
    [b2, rate(b2, b1, [a1, a2], !aWins), !aWins],
  ];
  const leaver = random() < LEAVE_SHARE ? Math.floor(random() * 4) : -1;
  const left = results[leaver];
  // Results 0 and 1 are partners, and so are 2 and 3
  const protectedOne = left && !left[2] ? results[leaver ^ 1] : undefined;
  if (left?.[2]) left[1] = rate(left[0], results[leaver ^ 1][0], leaver < 2 ? [b1, b2] : [a1, a2], false);
  const chance = winChance([a1, a2], [b1, b2]);
  const margin = 20 + 100 * random();
  results.forEach((result, i) => {
    if (result === protectedOne) return;
    const [person, skill, won] = result;
    const news = { won: won && result !== left, left: result === left, expected: i < 2 ? chance : 1 - chance, margin };
    Object.assign(person, afterMatch(person, skill, news, 1).after);
  });
  for (const [x, y] of [[a1, a2], [b1, b2]]) {
    x.partners = [y.userId, ...x.partners].slice(0, 3);
    y.partners = [x.userId, ...y.partners].slice(0, 3);
  }
}

const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const share = (list: number[], part: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * part)] ?? 0;

export interface QueueReport {
  matches: number;
  medianWaitSec: number;
  p90WaitSec: number;
  gaveUp: number;
  favourite: number;
  spread: number;
}

/** A fixed group that is always searching, playing (about 25 minutes) or on a short break. */
export function simulateQueue(active: number, hours: number, seed: number): QueueReport {
  const random = seededRandom(seed);
  const GIVE_UP_MS = 5 * 60_000;
  const everyone = people(active, random);
  // They have played before, so ratings are roughly right
  for (const p of everyone) Object.assign(p, { mu: p.skill + 60 * bell(random), sigma: 120 });
  const freeAt = new Map(everyone.map((p) => [p, random() * 25 * 60_000]));
  const byId = new Map(everyone.map((p) => [p.userId, p]));
  let waiting: Waiting[] = [];
  const waits: number[] = [];
  const favourites: number[] = [];
  const spreads: number[] = [];
  let quits = 0;

  for (let now = 0; now < hours * 3_600_000; now += 2000) {
    for (const [p, at] of freeAt) {
      if (at > now) continue;
      freeAt.delete(p);
      waiting.push({ userId: p.userId, mu: p.mu, sigma: p.sigma, partners: p.partners, since: now });
    }
    for (const w of waiting.filter((w) => now - w.since >= GIVE_UP_MS)) {
      quits += 1;
      freeAt.set(byId.get(w.userId)!, now + (5 + 10 * random()) * 60_000);
    }
    waiting = waiting.filter((w) => now - w.since < GIVE_UP_MS);
    for (const four of findTables(waiting, now, random)) {
      waiting = waiting.filter((w) => !four.includes(w));
      record(four, now);
    }
  }

  function record(four: Four, now: number): void {
    const [a1, b1, a2, b2] = four;
    const chance = winChance([a1, a2], [b1, b2]);
    favourites.push(Math.max(chance, 1 - chance));
    spreads.push(Math.max(...four.map((w) => w.mu)) - Math.min(...four.map((w) => w.mu)));
    waits.push(...four.map((w) => (now - w.since) / 1000));
    const seated = four.map((w) => byId.get(w.userId)!);
    play(seated, random);
    const endsAt = now + (20 + 10 * random()) * 60_000;
    for (const p of seated) freeAt.set(p, endsAt + 2 * 60_000 * random());
  }

  return {
    matches: favourites.length,
    medianWaitSec: share(waits, 0.5),
    p90WaitSec: share(waits, 0.9),
    gaveUp: quits / Math.max(1, quits + waits.length),
    favourite: average(favourites),
    spread: average(spreads),
  };
}

export interface RatingReport {
  games: number;
  /** How well the rating order matches true skill: 1 is perfect. */
  order: number;
  /** The same for the points everyone sees. */
  pointsOrder: number;
  /** How far the average rating moved from where everyone starts. */
  drift: number;
}

function rankOrder(values: number[]): number[] {
  const sorted = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const places: number[] = [];
  sorted.forEach(([, i], place) => (places[i] = place));
  return places;
}

/** Spearman's rank correlation. */
function sameOrder(a: number[], b: number[]): number {
  const [x, y] = [rankOrder(a), rankOrder(b)];
  const n = a.length;
  return 1 - (6 * x.reduce((sum, v, i) => sum + (v - y[i]) ** 2, 0)) / (n * (n ** 2 - 1));
}

/** Everyone plays `games` matches in tables of similar rating. */
export function simulateRatings(count: number, games: number, reportAt: number[], seed: number): RatingReport[] {
  const random = seededRandom(seed);
  const everyone = people(count - (count % 4), random);
  const reports: RatingReport[] = [];
  for (let game = 1; game <= games; game++) {
    // A little disorder, like a queue: neighbours in rating, but not always the same ones
    const near = new Map(everyone.map((p) => [p, p.mu + 50 * bell(random)]));
    const line = [...everyone].sort((a, b) => near.get(a)! - near.get(b)!);
    for (let i = 0; i < line.length; i += 4) {
      const [w, x, y, z] = line.slice(i, i + 4);
      play([w, x, z, y], random);
    }
    if (!reportAt.includes(game)) continue;
    reports.push({
      games: game,
      order: sameOrder(everyone.map((p) => p.mu), everyone.map((p) => p.skill)),
      pointsOrder: sameOrder(everyone.map((p) => p.points), everyone.map((p) => p.skill)),
      drift: average(everyone.map((p) => p.mu)) - newRating().mu,
    });
  }
  return reports;
}

