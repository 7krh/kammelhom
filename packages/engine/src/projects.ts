import { SEQUENCE_ORDER, SUITS } from './deck.js';
import {
  Card,
  GameMode,
  Project,
  ProjectCounts,
  ProjectType,
  Rank,
  Seat,
  Suit,
  Team,
  nextSeat,
} from './types.js';

export const PROJECT_LABELS_AR: Record<ProjectType, string> = {
  sira: 'سرا',
  '50': 'خمسين',
  '100': 'مية',
  '400': 'أربعمية',
};

const FOUR_OF_A_KIND_RANKS: Rank[] = ['A', 'K', 'Q', 'J', '10'];

export function createZeroProjectCounts(): ProjectCounts {
  return { '400': 0, '100': 0, '50': 0, sira: 0 };
}

/**
 * Finds all maximal same-suit consecutive runs in a card set.
 */
function findSuitRuns(cards: Card[]): { suit: Suit; run: Card[] }[] {
  const runs: { suit: Suit; run: Card[] }[] = [];
  for (const suit of SUITS) {
    const suited = cards
      .filter((c) => c.suit === suit)
      .sort((a, b) => SEQUENCE_ORDER[a.rank] - SEQUENCE_ORDER[b.rank]);
    let run: Card[] = [];
    const flush = () => {
      if (run.length >= 3) {
        runs.push({ suit, run: [...run] });
      }
      run = [];
    };
    for (const card of suited) {
      if (run.length === 0) {
        run.push(card);
      } else if (SEQUENCE_ORDER[card.rank] === SEQUENCE_ORDER[run[run.length - 1].rank] + 1) {
        run.push(card);
      } else {
        flush();
        run.push(card);
      }
    }
    flush();
  }
  return runs;
}

/**
 * Detects all valid projects in a player's 8-card hand according to official Saudi Baloot rules:
 * - 400: 4 Aces (SUN ONLY!). In Hokm, 4 Aces = 100.
 * - 100: 4 of K, Q, J, 10 (or A in Hokm); OR 5+ consecutive cards in same suit.
 * - 50: 4 consecutive cards in same suit.
 * - Sira: 3 consecutive cards in same suit.
 * Cards are never reused across two projects. Taking a 4-of-a-kind still preserves
 * any remaining non-overlapping sequence (e.g., 4 Kings + 10-J-Q spades = 100 + Sira).
 */
export function detectProjects(hand: Card[], mode: GameMode, seat: Seat): Project[] {
  const candidates: Project[] = [];

  // 1. Four of a kind (A, K, Q, J, 10 — NEVER 9, 8, 7)
  for (const rank of FOUR_OF_A_KIND_RANKS) {
    const matching = hand.filter((c) => c.rank === rank);
    if (matching.length === 4) {
      const is400 = rank === 'A' && mode === 'sun';
      const type: ProjectType = is400 ? '400' : '100';
      candidates.push({
        id: `${seat}-${type}-4k-${rank}`,
        type,
        cards: matching,
        seat,
        abnat: is400 ? 400 : 100,
        isFourOfAKind: true,
        topRankOrder: SEQUENCE_ORDER[rank],
      });
    }
  }

  // 2. Same-suit sequences (3 = sira, 4 = 50, 5+ = 100)
  for (const { suit, run } of findSuitRuns(hand)) {
    if (run.length >= 5) {
      const top5 = run.slice(run.length - 5);
      candidates.push({
        id: `${seat}-100-seq-${suit}-${top5[4].rank}`,
        type: '100',
        cards: top5,
        seat,
        abnat: 100,
        isFourOfAKind: false,
        topRankOrder: SEQUENCE_ORDER[top5[4].rank],
        suit,
      });
      if (run.length === 8) {
        const bottom3 = run.slice(0, 3);
        candidates.push({
          id: `${seat}-sira-seq-${suit}-${bottom3[2].rank}`,
          type: 'sira',
          cards: bottom3,
          seat,
          abnat: 20,
          isFourOfAKind: false,
          topRankOrder: SEQUENCE_ORDER[bottom3[2].rank],
          suit,
        });
      }
    } else if (run.length === 4) {
      candidates.push({
        id: `${seat}-50-seq-${suit}-${run[3].rank}`,
        type: '50',
        cards: [...run],
        seat,
        abnat: 50,
        isFourOfAKind: false,
        topRankOrder: SEQUENCE_ORDER[run[3].rank],
        suit,
      });
    } else if (run.length === 3) {
      candidates.push({
        id: `${seat}-sira-seq-${suit}-${run[2].rank}`,
        type: 'sira',
        cards: [...run],
        seat,
        abnat: 20,
        isFourOfAKind: false,
        topRankOrder: SEQUENCE_ORDER[run[2].rank],
        suit,
      });
    }
  }

  // Priority: higher value > 4-of-a-kind beats 5-card sequence > higher top rank
  candidates.sort((a, b) => {
    if (b.abnat !== a.abnat) return b.abnat - a.abnat;
    if (a.isFourOfAKind !== b.isFourOfAKind) return a.isFourOfAKind ? -1 : 1;
    return b.topRankOrder - a.topRankOrder;
  });

  const selected: Project[] = [];
  const usedCardIds = new Set<string>();
  for (const proj of candidates) {
    if (proj.cards.every((c) => !usedCardIds.has(c.id))) {
      selected.push(proj);
      for (const c of proj.cards) usedCardIds.add(c.id);
    }
  }

  // Second pass on remaining unused cards for sequences liberated by a 4-of-a-kind
  const remainingCards = hand.filter((c) => !usedCardIds.has(c.id));
  if (remainingCards.length >= 3) {
    for (const { suit, run } of findSuitRuns(remainingCards)) {
      const type: ProjectType = run.length >= 5 ? '100' : run.length === 4 ? '50' : 'sira';
      const slice = run.length >= 5 ? run.slice(run.length - 5) : [...run];
      const top = slice[slice.length - 1];
      selected.push({
        id: `${seat}-${type}-seq-${suit}-${top.rank}`,
        type,
        cards: slice,
        seat,
        abnat: type === '100' ? 100 : type === '50' ? 50 : 20,
        isFourOfAKind: false,
        topRankOrder: SEQUENCE_ORDER[top.rank],
        suit,
      });
      for (const c of slice) usedCardIds.add(c.id);
    }
  }

  return selected;
}

/**
 * Matches a player's Trick-1 announced project counts (e.g., `{ sira: 1, '50': 1 }`) against
 * their actual initial 8-card hand without leaking hints or allowing fake/non-existent projects:
 * - `'400'` is NEVER allowed in Hokm (ignored if passed).
 * - Total valid projects in an 8-card hand is capped at 2 (mathematically max 2 non-overlapping sets).
 * - Supports declaring a lower sequence tier than held (e.g., calling Sira when holding a 4-card run 50)
 *   by selecting the highest valid non-overlapping subset of cards for each declared type.
 */
export function matchDeclaredCountsToHand(
  initialHand: Card[],
  mode: GameMode,
  seat: Seat,
  requested: Partial<Record<ProjectType, number>>
): Project[] {
  const sanitized: ProjectCounts = {
    '400': mode === 'sun' ? Math.min(1, Math.max(0, Math.floor(requested['400'] ?? 0))) : 0,
    '100': Math.min(2, Math.max(0, Math.floor(requested['100'] ?? 0))),
    '50': Math.min(2, Math.max(0, Math.floor(requested['50'] ?? 0))),
    sira: Math.min(2, Math.max(0, Math.floor(requested.sira ?? 0))),
  };

  const matched: Project[] = [];
  const usedIds = new Set<string>();
  const maxTotal = 2;

  const tryClaimFourOfAKind = (type: '400' | '100'): Project | null => {
    const allowedRanks: Rank[] =
      type === '400'
        ? mode === 'sun'
          ? ['A']
          : []
        : mode === 'sun'
          ? ['K', 'Q', 'J', '10']
          : ['A', 'K', 'Q', 'J', '10'];

    for (const rank of allowedRanks) {
      const cards = initialHand.filter((c) => c.rank === rank && !usedIds.has(c.id));
      if (cards.length === 4) {
        return {
          id: `${seat}-${type}-4k-${rank}`,
          type,
          cards,
          seat,
          abnat: type === '400' ? 400 : 100,
          isFourOfAKind: true,
          topRankOrder: SEQUENCE_ORDER[rank],
        };
      }
    }
    return null;
  };

  const tryClaimSequence = (type: '100' | '50' | 'sira'): Project | null => {
    const neededLen = type === '100' ? 5 : type === '50' ? 4 : 3;
    const avail = initialHand.filter((c) => !usedIds.has(c.id));
    const runs = findSuitRuns(avail).filter((r) => r.run.length >= neededLen);
    if (runs.length === 0) return null;

    // Pick highest top-rank sequence available
    let best: { suit: Suit; slice: Card[]; topRankOrder: number } | null = null;
    for (const { suit, run } of runs) {
      const slice = run.slice(run.length - neededLen);
      const topRankOrder = SEQUENCE_ORDER[slice[slice.length - 1].rank];
      if (!best || topRankOrder > best.topRankOrder) {
        best = { suit, slice, topRankOrder };
      }
    }
    if (!best) return null;
    const top = best.slice[best.slice.length - 1];
    return {
      id: `${seat}-${type}-seq-${best.suit}-${top.rank}-${matched.length}`,
      type,
      cards: best.slice,
      seat,
      abnat: type === '100' ? 100 : type === '50' ? 50 : 20,
      isFourOfAKind: false,
      topRankOrder: best.topRankOrder,
      suit: best.suit,
    };
  };

  // Claim in descending order: 400 -> 100 (4-of-a-kind before 5-seq) -> 50 -> sira
  const order: ProjectType[] = ['400', '100', '50', 'sira'];
  for (const type of order) {
    for (let i = 0; i < sanitized[type]; i++) {
      if (matched.length >= maxTotal) break;
      let found: Project | null = null;
      if (type === '400') {
        found = tryClaimFourOfAKind('400');
      } else if (type === '100') {
        found = tryClaimFourOfAKind('100') ?? tryClaimSequence('100');
      } else {
        found = tryClaimSequence(type);
      }
      if (found) {
        matched.push(found);
        for (const c of found.cards) usedIds.add(c.id);
      }
    }
  }

  return matched;
}

/**
 * Checks if a hand contains Baloot (King + Queen of the trump suit in Hokm).
 * Baloot is independent of all other projects and is never cancelled.
 */
export function hasBaloot(hand: Card[], mode: GameMode, trumpSuit: Suit | null): boolean {
  if (mode !== 'hokm' || !trumpSuit) return false;
  const hasK = hand.some((c) => c.suit === trumpSuit && c.rank === 'K');
  const hasQ = hand.some((c) => c.suit === trumpSuit && c.rank === 'Q');
  return hasK && hasQ;
}

export function seatOrderPriority(seat: Seat, dealerSeat: Seat): number {
  // Right of dealer (nextSeat(dealerSeat)) has highest priority (0), dealer has lowest (3)
  let cur = nextSeat(dealerSeat);
  for (let i = 0; i < 4; i++) {
    if (cur === seat) return i;
    cur = nextSeat(cur);
  }
  return 3;
}

/**
 * Compares two individual projects according to official Saudi Baloot rules.
 * Returns > 0 if `a` beats `b`:
 * 1. Higher value tier wins (400 > 100 > 50 > Sira).
 * 2. Within 100: 4-of-a-kind ALWAYS beats 5-card sequence (المية المتساوية تقهر المتسلسلة)!
 * 3. Same kind & tier: Higher top rank wins (A > K > Q > J > 10 > 9 > 8 > 7).
 * 4. Complete tie: Seat earlier counter-clockwise from right of dealer wins!
 */
export function compareProjects(a: Project, b: Project, dealerSeat: Seat): number {
  if (a.abnat !== b.abnat) return a.abnat - b.abnat;
  // Rule 2: 4-of-a-kind 100 ALWAYS beats 5-card sequence 100 regardless of top rank!
  if (a.isFourOfAKind !== b.isFourOfAKind) return a.isFourOfAKind ? 1 : -1;
  // Rule 3: Higher top rank wins (A > K > Q > J > 10 > 9 > 8 > 7)
  if (a.topRankOrder !== b.topRankOrder) return a.topRankOrder - b.topRankOrder;
  // Rule 4: Seat closer counter-clockwise to right-of-dealer wins exact tie
  return seatOrderPriority(b.seat, dealerSeat) - seatOrderPriority(a.seat, dealerSeat);
}

/**
 * Resolves all declared projects across the 4 seats at the end of Trick 1.
 * Only the team holding the single strongest project keeps ALL of its declared projects;
 * the opposing team's projects are completely cancelled.
 */
export function resolveDeclaredProjects(
  declaredBySeat: Record<Seat, Project[]>,
  dealerSeat: Seat
): { winningTeam: Team | null; winningProjects: Project[]; contestedSameTier: boolean } {
  const allUs: Project[] = [...declaredBySeat[0], ...declaredBySeat[2]];
  const allThem: Project[] = [...declaredBySeat[1], ...declaredBySeat[3]];

  if (allUs.length === 0 && allThem.length === 0) {
    return { winningTeam: null, winningProjects: [], contestedSameTier: false };
  }
  if (allUs.length > 0 && allThem.length === 0) {
    return { winningTeam: 'us', winningProjects: allUs, contestedSameTier: false };
  }
  if (allThem.length > 0 && allUs.length === 0) {
    return { winningTeam: 'them', winningProjects: allThem, contestedSameTier: false };
  }

  const bestUs = allUs.reduce((best, p) => (compareProjects(p, best, dealerSeat) > 0 ? p : best));
  const bestThem = allThem.reduce((best, p) => (compareProjects(p, best, dealerSeat) > 0 ? p : best));
  const contestedSameTier = bestUs.abnat === bestThem.abnat;

  const cmp = compareProjects(bestUs, bestThem, dealerSeat);
  if (cmp >= 0) {
    return { winningTeam: 'us', winningProjects: allUs, contestedSameTier };
  }
  return { winningTeam: 'them', winningProjects: allThem, contestedSameTier };
}

/**
 * Converts a project to game points (NOT raw Abnat):
 * - Hokm: sira=2, 50=5, 100=10
 * - Sun: sira=4, 50=10, 100=20, 400=40
 */
export function projectGamePoints(project: Project, mode: GameMode): number {
  if (mode === 'hokm') {
    return Math.round(project.abnat / 10);
  }
  if (project.type === '400') return 40;
  return Math.round((project.abnat * 2) / 10);
}

/**
 * Converts a project to Abnat equivalent for Khosara threshold comparison.
 * In Hokm: raw Abnat (20, 50, 100).
 * In Sun: gamePoints * 10 (40, 100, 200, 400) compared against 2 * trickAbnat.
 */
export function projectComparisonAbnat(project: Project, mode: GameMode): number {
  return projectGamePoints(project, mode) * 10;
}
