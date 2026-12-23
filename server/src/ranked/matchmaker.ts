import { winChance, type Skill } from './rating.js';

/** Finds fair tables among waiting players. The rules: docs/architecture/accounts-and-ranked.md. */
export interface Waiting extends Skill {
  userId: string;
  since: number;
  /** Partners in the last three matches. */
  partners: string[];
}

export type Four = [Waiting, Waiting, Waiting, Waiting];

const MAX_CANDIDATES = 7;
const seconds = (ms: number) => ms / 1000;

/** How far apart two ratings may be for someone who waited this long. */
export function rangeAfter(waitedMs: number): number {
  const waited = seconds(waitedMs);
  return waited >= 150 ? Infinity : Math.min(600, 100 + 50 * Math.floor(waited / 15));
}

const metLately = (a: Waiting, b: Waiting) => a.partners.includes(b.userId) || b.partners.includes(a.userId);

/** How good a table is, lowest is best. Partners sit opposite each other. */
export function fitness([a1, b1, a2, b2]: Four): { cost: number; favourite: number } {
  const chance = winChance([a1, a2], [b1, b2]);
  const favourite = Math.max(chance, 1 - chance);
  const ratings = [a1, b1, a2, b2].map((p) => p.mu);
  const spread = Math.max(...ratings) - Math.min(...ratings);
  const repeats = Number(metLately(a1, a2)) + Number(metLately(b1, b2));
  return { cost: spread / 100 + 20 * (favourite - 0.5) + 4 * repeats, favourite };
}

/** The best table for `anchor`: partners sit opposite each other, at places 0 and 2, 1 and 3. */
function bestTable(anchor: Waiting, others: Waiting[], now: number): Four | null {
  const gap = (p: Waiting) => Math.abs(p.mu - anchor.mu);
  const urgency = (p: Waiting) => gap(p) - seconds(now - p.since);
  const near = others
    .filter((p) => gap(p) <= Math.max(rangeAfter(now - anchor.since), rangeAfter(now - p.since)))
    .sort((a, b) => urgency(a) - urgency(b))
    .slice(0, MAX_CANDIDATES);

  let best: Four | null = null;
  let bestCost = Infinity;
  const consider = (table: Four) => {
    const { cost, favourite } = fitness(table);
    const longestWait = Math.max(...table.map((p) => now - p.since));
    if (favourite > (seconds(longestWait) >= 90 ? 0.7 : 0.6)) return;
    if (cost < bestCost) [best, bestCost] = [table, cost];
  };
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      for (let k = j + 1; k < near.length; k++) {
        const [x, y, z] = [near[i], near[j], near[k]];
        consider([anchor, y, x, z]);
        consider([anchor, x, y, z]);
        consider([anchor, x, z, y]);
      }
    }
  }
  return best;
}

/** All tables that can be made now, longest wait first. The order in each is the seats. */
export function findTables(waiting: Waiting[], now: number, random: () => number): Four[] {
  const tables: Four[] = [];
  let left = [...waiting].sort((a, b) => a.since - b.since);
  for (const anchor of [...left]) {
    if (!left.includes(anchor)) continue;
    const table = bestTable(anchor, left.filter((p) => p !== anchor), now);
    if (!table) continue;
    left = left.filter((p) => !table.includes(p));
    // Seat 0 deals first, so turning the table also picks a random dealer
    const turn = Math.floor(random() * 4);
    tables.push(table.map((_, i) => table[(i + turn) % 4]) as Four);
  }
  return tables;
}
