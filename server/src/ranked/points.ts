import { RANK_LINES, rankAt, type PointPart, type RankedSkills } from '@kammelhom/engine';
import { newSkill, type Skill, softSkill } from './rating.js';

/**
 * The points players see. They follow the hidden skill, and every match says what moved them. The formula and
 * how it was tested: docs/architecture/accounts-and-ranked.md.
 */

/** What was lost, or how often it went well, and out of how many. */
type Share = [sum: number, of: number];

/** How someone played. For cards: points lost against the best card they could have played. */
export interface Tally {
  play: Share;
  /** The cards played while their partner was winning the trick. */
  help: Share;
  buy: Share;
  qayd: Share;
}

export interface Rating extends Skill {
  points: number;
  games: number;
  wins: number;
  /** Wins in a row, or losses as a negative number. */
  streak: number;
  /** The first loss at the bottom of a rank does not cost the rank. */
  shield: boolean;
  /** The last match, for the top rank that has to be kept up. */
  lastAt: number;
  tally: Tally;
  /** The best quality of one match, in percent. */
  best: number;
  /** Staff started this season again for them. Older matches no longer count. */
  resetAt?: number;
}

export interface MatchNews {
  won: boolean;
  left: boolean;
  /** The chance to win, from the hidden skills. */
  expected: number;
  /** How far apart the scores were. Null if the match was not finished. */
  margin: number | null;
  tally?: Tally;
  /** A computer player has no first matches. */
  steady?: boolean;
}

const STEP = 45;
const TOP = RANK_LINES[RANK_LINES.length - 1].from;
const DAY = 86_400_000;
/** The top rank starts to fade after a week without a match. */
const FADE_AFTER_DAYS = 7;
const FADE_PER_DAY = 20;
/** A rank appears after this many matches of a season. Leaving one counts too, as a loss. */
export const PLACEMENTS = 5;
/** Nobody starts above this, and everyone a little below what they showed, so there is something to climb. */
const PLACED_BELOW = 1500;
const PLACED_SHARE = 0.85;
/** The first matches of a season count up to double. */
const FIRST_MATCHES = 10;
const LEAVE_COST = 15;
const QUALITY_POINTS = 3;
/** Fewer cards with a real choice say nothing. */
const CARDS_NEEDED = 20;
/** Losses cost less in the first two ranks. */
const SOFTER = [0.5, 0.75];

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

export const noTally = (): Tally => ({ play: [0, 0], help: [0, 0], buy: [0, 0], qayd: [0, 0] });

export const newRating = (): Rating => ({
  ...newSkill(),
  points: 0,
  games: 0,
  wins: 0,
  streak: 0,
  shield: true,
  lastAt: 0,
  tally: noTally(),
  best: 0,
});

/** The points that belong to a hidden skill. */
export const pointsFor = (mu: number): number => Math.max(0, ((mu - 620) / 780) * TOP);

/** The start of a season for someone who played an earlier one: what is known of their skill leads the new rank. */
export const softReset = (last: Rating): Rating => ({ ...newRating(), ...softSkill(last) });

export const placementsLeft = ({ games }: Pick<Rating, 'games'>): number => Math.max(0, PLACEMENTS - games);

/** The points at a moment: whoever stays away from the top rank slides down inside it. */
export function pointsAt({ points, lastAt }: Pick<Rating, 'points' | 'lastAt'>, now: number): number {
  const days = Math.floor((now - lastAt) / DAY) - FADE_AFTER_DAYS;
  return points <= TOP || lastAt === 0 || days <= 0 ? points : Math.max(TOP, points - FADE_PER_DAY * days);
}

/** Points set by hand. The hidden skill moves as far, or the next matches would pull them back. */
export const movedTo = (rating: Rating, points: number, now: number): Rating => ({
  ...rating,
  mu: rating.mu + ((points - pointsAt(rating, now)) / TOP) * 780,
  points,
  lastAt: now,
});

const add = (a: Share, b: Share): Share => [a[0] + b[0], a[1] + b[1]];
const cardsOf = (t: Tally): Share => add(t.play, t.help);

/** What people of each skill lose per card, and how much that changes from match to match (`mu`, average, spread). */
const USUAL = [[605, 0.94, 0.35], [823, 0.85, 0.34], [973, 0.81, 0.35], [1205, 0.35, 0.15], [1395, 0.18, 0.08]];

function usualFor(mu: number): [average: number, spread: number] {
  const next = USUAL.findIndex((u) => u[0] >= mu);
  if (next === 0 || next === -1) return USUAL.at(next)!.slice(1) as [number, number];
  const [low, high] = [USUAL[next - 1], USUAL[next]];
  const part = (mu - low[0]) / (high[0] - low[0]);
  return [1, 2].map((i) => low[i] + part * (high[i] - low[i])) as [number, number];
}

/**
 * The skill after the first matches: from the results, and from how the cards were played. Few matches say
 * little, so every skill is weighed by how well it explains both.
 */
function judgedSkill({ mu, sigma }: Skill, tally: Tally): Skill {
  const [lost, cards] = cardsOf(tally);
  if (cards < CARDS_NEEDED) return { mu, sigma };
  let [total, sum, squares] = [0, 0, 0];
  for (let m = mu - 3 * sigma; m <= mu + 3 * sigma; m += sigma / 10) {
    const [average, spread] = usualFor(m);
    // People have their own style, which no number of matches averages out
    const doubt = spread ** 2 / PLACEMENTS + 0.15 ** 2;
    const weight = Math.exp(-(((m - mu) / sigma) ** 2) / 2 - (lost / cards - average) ** 2 / (2 * doubt)) / Math.sqrt(doubt);
    [total, sum, squares] = [total + weight, sum + weight * m, squares + weight * m * m];
  }
  const mean = sum / total;
  return { mu: mean, sigma: Math.sqrt(squares / total - mean ** 2) };
}

const percent = ([lost, cards]: Share) => Math.round(100 * Math.exp(-lost / cards / 2));

/** In percent, or null when there was too little to judge. */
export const qualityOf = (tally: Tally | undefined): number | null => {
  const cards = tally && cardsOf(tally);
  return cards && cards[1] >= CARDS_NEEDED ? percent(cards) : null;
};

export function skillsOf({ tally, best }: Rating): RankedSkills {
  const share = ([good, all]: Share) => Math.round((100 * good) / all);
  return {
    play: tally.play[1] >= 40 ? percent(tally.play) : null,
    help: tally.help[1] >= 20 ? percent(tally.help) : null,
    buy: tally.buy[1] >= 5 ? share(tally.buy) : null,
    qayd: tally.qayd[1] >= 3 ? share(tally.qayd) : null,
    best: best || null,
  };
}

/** `before.points` are the ones at the time of the match, `skill` is the hidden skill after it. */
export function afterMatch(before: Rating, skill: Skill, match: MatchNews, now: number): { after: Rating; parts: PointPart[] } {
  const { won, left, expected, margin, tally, steady } = match;
  const all = before.tally;
  const after: Rating = {
    ...before,
    ...skill,
    games: before.games + 1,
    wins: before.wins + (won ? 1 : 0),
    streak: won ? Math.max(1, before.streak + 1) : Math.min(-1, before.streak - 1),
    lastAt: now,
    tally: tally
      ? { play: add(all.play, tally.play), help: add(all.help, tally.help), buy: add(all.buy, tally.buy), qayd: add(all.qayd, tally.qayd) }
      : all,
    best: Math.max(before.best, qualityOf(tally) ?? 0),
  };
  if (!steady && placementsLeft(before) > 0) {
    if (placementsLeft(after) > 0) return { after: { ...after, points: 0 }, parts: [] };
    const placed = judgedSkill(skill, after.tally);
    const points = Math.min(PLACED_BELOW - 1, Math.round(PLACED_SHARE * pointsFor(placed.mu)));
    return { after: { ...after, ...placed, points, streak: 0, shield: true }, parts: [] };
  }

  const { streak } = after;
  const surprise = (won ? 1 : 0) - expected;
  const parts: Partial<Record<PointPart['kind'], number>> = {
    result: STEP * (won ? 0.5 : -0.5) + 2.5,
    rivals: left ? Math.min(0, STEP * (0.5 - expected)) : STEP * (0.5 - expected),
  };
  if (margin !== null && !left) parts.score = STEP * surprise * (0.3 * Math.min(1, margin / 120) - 0.15);

  // Towards the points that belong to the hidden skill: faster from far below, and on a streak
  const gap = pointsFor(skill.mu) - before.points;
  const pull = (most: number) =>
    gap > 0 ? Math.min(most + Math.max(0, (gap - 150) / 10), gap / 15, 40) : Math.max(-most, gap / 30);
  // Nothing makes leaving cheaper
  parts.level = left ? Math.min(0, pull(10)) : pull(10);
  // A streak counts only until the points reach the skill, so luck alone carries nobody up
  if (streak >= 3 && gap > 0) parts.streak = Math.min(8, 2 * (streak - 1), gap / 15);
  if (streak <= -3 && gap < 0 && !left) parts.streak = pull(18) - parts.level;

  const sum = () => Object.values(parts).reduce((a, b) => a + b, 0);
  const first = steady ? 0 : Math.max(0, 1 - before.games / FIRST_MATCHES);
  if (first > 0) parts.start = (sum() - 2.5) * first;

  const cards = tally && cardsOf(tally);
  if (cards && cards[1] >= CARDS_NEEDED && !left) {
    const [average, spread] = usualFor(before.mu);
    parts.quality = clamp(((average - cards[0] / cards[1]) / spread) * (QUALITY_POINTS / 2), -QUALITY_POINTS, QUALITY_POINTS);
  }

  // A win always brings something, and a loss always costs something
  parts.result! += won ? Math.max(0, 8 - sum()) : Math.min(0, -5 - sum());
  const rank = RANK_LINES.findIndex((l) => l.rank === rankAt(before.points));
  const floor = RANK_LINES[rank].from;
  let { shield } = before;
  if (left) parts.left = -LEAVE_COST;
  else if (!won) {
    const cost = sum();
    let paid = cost * (SOFTER[rank] ?? 1);
    if (shield && before.points + paid < floor) {
      paid = floor - before.points;
      shield = false;
    }
    parts.guard = paid - cost;
  }
  const points = Math.max(0, Math.round(before.points + sum()));
  if (points % 300 >= 30 || points > TOP) shield = true;

  // Whole numbers that add up: what rounding leaves over goes to the result
  const change = points - before.points;
  const shown = (Object.entries(parts) as [PointPart['kind'], number][]).map(([kind, n]) => ({ kind, points: Math.round(n) }));
  shown[0].points += change - shown.reduce((total, p) => total + p.points, 0);

  return { after: { ...after, points, shield }, parts: shown.filter((p) => p.points !== 0) };
}
