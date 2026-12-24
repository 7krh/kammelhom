import { betterCard, getLegalCards, type Card, type FilmState, type RoundState, type Seat } from '@kammelhom/engine';
import type { Reel } from './reel';

export interface Hint { frame: number; played: string; card: Card }
/** Points a card has to give away on average. Below this it is a matter of taste. */
const WORTH = 4;
const WORLDS = 300;

/** Everybody gets the same answer for the same match. */
function seeded(text: string): () => number {
  let a = [...text].reduce((sum, c) => Math.imul(sum ^ c.charCodeAt(0), 16777619), 2166136261);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let n = Math.imul(a ^ (a >>> 15), 1 | a);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

/** The round without what others had not shown yet: nobody is judged by cards they could not see. */
function seenBy(round: RoundState, seat: Seat): RoundState {
  const isShown = (s: Seat) => s === seat || round.placedProjectSeats.includes(s);
  const declared = (s: Seat) => (isShown(s) ? round.declaredProjects[s] : []);
  return {
    ...round,
    declaredProjects: { 0: declared(0), 1: declared(1), 2: declared(2), 3: declared(3) },
    winningProjects: round.winningProjects.filter((p) => isShown(p.seat)),
  };
}

const playsOf = (round: RoundState) => [...round.completedTricks.flatMap((t) => t.plays), ...round.currentTrick];

/** The newest card on the table, or null. */
export function lastCard({ round, phase }: FilmState): string | null {
  return round && phase === 'playing' ? (playsOf(round).at(-1)?.card.id ?? null) : null;
}

/** Where `seat` had a clearly better card in this deal. */
export function hintsFor({ frames, deals }: Reel, deal: number, seat: Seat): Hint[] {
  const hints: Hint[] = [];
  for (let i = deals[deal] + 1; i < (deals[deal + 1] ?? frames.length); i++) {
    const [before, after] = [frames[i - 1].state, frames[i].state];
    const round = before.round;
    // In a gahwa only winning counts, not the points
    if (before.phase !== 'playing' || !round?.mode || !after.round || round.doubleLevel === 'gahwa') continue;
    const was = playsOf(round).length;
    const plays = playsOf(after.round);
    const play = plays[was];
    // More than one at a time is a Sawa
    if (plays.length !== was + 1 || play.seat !== seat || !round.hands[seat].some((c) => c.id === play.card.id)) continue;
    const { legalCards } = getLegalCards(round.hands[seat], seat, round.currentTrick, round.mode, round.trumpSuit, round.hokmOpenMode);
    const better = betterCard(seenBy(round, seat), seat, legalCards, play.card.id, WORLDS, seeded(`${play.card.id}${before.scoreUs}${before.scoreThem}${i}`));
    if (better && better.by >= WORTH) hints.push({ frame: i, played: play.card.id, card: better.card });
  }
  return hints;
}
