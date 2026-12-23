import type { BotLevel } from '@kammelhom/engine';

/**
 * The hidden skill: Weng-Lin rating (Bradley-Terry, full pairs). The formulas and why these numbers were chosen:
 * docs/architecture/accounts-and-ranked.md.
 */
export interface Skill {
  /** The estimate. */
  mu: number;
  /** How unsure it is. */
  sigma: number;
}

/** Raise it when a number below changes, so old matches can be told from new ones. */
export const RATING_VERSION = 2;
const START = { mu: 1000, sigma: 250 };
/** Luck in one match. */
const BETA = 450;
/** A little doubt added before every match, so nobody's rating freezes. */
const TAU = 2.5;

/** The computer players on the same scale, from thousands of matches between their levels (`npm run sim:bots`). */
const LEVEL_MU: Record<BotLevel, number> = { 1: 605, 2: 823, 3: 973, 4: 1205, 5: 1395 };
export const skillOfLevel = (level: BotLevel): Skill => ({ mu: LEVEL_MU[level], sigma: 80 });
export const levelNear = (mu: number): BotLevel =>
  ([1, 2, 3, 4, 5] as BotLevel[]).reduce((a, b) => (Math.abs(LEVEL_MU[b] - mu) < Math.abs(LEVEL_MU[a] - mu) ? b : a));

/** Quick play has its own hidden skill. It starts a little low, so the first tables are easy. */
export const QUICK_START: Skill = { mu: 900, sigma: 300 };

const variance = (p: Skill) => p.sigma ** 2 + TAU ** 2;
const uncertainty = (players: Skill[]) => Math.sqrt(players.reduce((sum, p) => sum + variance(p), 2 * BETA ** 2));

/** The chance that the first pair beats the second. */
export function winChance(a: [Skill, Skill], b: [Skill, Skill]): number {
  const lead = a[0].mu + a[1].mu - b[0].mu - b[1].mu;
  return 1 / (1 + Math.exp(-lead / uncertainty([...a, ...b])));
}

/** One player's skill after a match. Each player is rated alone, because a leaver loses even if the team won. */
export function rate(me: Skill, partner: Skill, opponents: [Skill, Skill], won: boolean): Skill {
  const c = uncertainty([me, partner, ...opponents]);
  const expected = winChance([me, partner], opponents);
  const mine = variance(me);
  const team = Math.sqrt(mine + variance(partner));
  const learned = (mine / c ** 2) * (team / c) * expected * (1 - expected);
  return {
    mu: me.mu + (mine / c) * ((won ? 1 : 0) - expected),
    sigma: Math.sqrt(mine * Math.max(0.0001, 1 - learned)),
  };
}

export const newSkill = (): Skill => ({ ...START });

/** The start of a season for someone who played an earlier one: closer to the middle, and less sure. */
export const softSkill = (last: Skill): Skill => ({
  mu: START.mu + 0.75 * (last.mu - START.mu),
  sigma: Math.min(START.sigma, Math.sqrt(last.sigma ** 2 + 100 ** 2)),
});
