import { CHARACTERS, type BotLevel, type Character } from '@kammelhom/engine';
import type { Four, Waiting } from './matchmaker.js';
import { fitness, rangeAfter } from './matchmaker.js';
import { newRating, type Rating } from './points.js';
import { skillOfLevel } from './rating.js';

/** The computer players in ranked: they fill tables, win and lose points, and are always marked as computers. */
const PREFIX = 'bot:';
const START_POINTS: Record<BotLevel, number> = { 1: 180, 2: 600, 3: 1000, 4: 1650, 5: 2175 };

const BY_ID = new Map(CHARACTERS.map((c) => [PREFIX + c.id, c]));

export const isComputer = (userId: string): boolean => userId.startsWith(PREFIX);
/** Undefined for one that is no longer in the game. */
export const computerOf = (userId: string): Character | undefined => BY_ID.get(userId);
export const COMPUTER_IDS: readonly string[] = [...BY_ID.keys()];

/** Where a computer player begins every season: near the points of its level, but not all at the same place. */
export function computerRating(userId: string): Rating {
  const level = BY_ID.get(userId)?.level ?? 3;
  let hash = 7;
  for (const letter of userId) hash = (hash * 31 + letter.charCodeAt(0)) % 100_003;
  return { ...newRating(), ...skillOfLevel(level), points: START_POINTS[level] - 90 + (hash % 181) };
}

/**
 * A table for someone who waited long enough: with up to two others of about their strength, and computer
 * players in the other seats. Of many tables that are possible it takes a fair one.
 */
export function fillTable(anchor: Waiting, others: Waiting[], now: number, taken: ReadonlySet<string>, random: () => number): Four {
  const gap = (p: Waiting) => Math.abs(p.mu - anchor.mu);
  const people = [
    anchor,
    ...others
      .filter((p) => p !== anchor && gap(p) <= rangeAfter(Math.max(now - anchor.since, now - p.since)))
      .sort((a, b) => gap(a) - gap(b))
      .slice(0, 2),
  ];
  const usual = people.reduce((sum, p) => sum + p.mu, 0) / people.length;
  const pool = COMPUTER_IDS.filter((id) => !taken.has(id))
    .map((userId): Waiting => ({ userId, ...skillOfLevel(BY_ID.get(userId)!.level), since: now, partners: [] }))
    .map((p) => ({ p, far: Math.abs(p.mu - usual) + random() }))
    .sort((a, b) => a.far - b.far)
    .slice(0, 45)
    .map(({ p }) => p);

  let best: Four | null = null;
  let bestCost = Infinity;
  for (let i = 0; i < 60; i++) {
    const table = [...people];
    while (table.length < 4) {
      const pick = pool[Math.floor(random() * pool.length)];
      if (!table.includes(pick)) table.push(pick);
    }
    for (let j = 3; j > 0; j--) {
      const k = Math.floor(random() * (j + 1));
      [table[j], table[k]] = [table[k], table[j]];
    }
    const { cost } = fitness(table as Four);
    if (cost < bestCost) [best, bestCost] = [table as Four, cost];
  }
  return best!;
}
