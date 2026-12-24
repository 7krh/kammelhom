import type { FinishedRound } from './staff.js';
import type { BidRecord, Card, DoubleLevel, GameMode, MatchState, ProjectType, Rank, RoundSummary, Seat, Suit } from './types.js';

/** A finished match, card by card. Cards are written in two letters, such as `As` or `Th`, to keep it small. */
export interface ReplayRound {
  /** Counts the rounds from 1. */
  n: number;
  dealer: Seat;
  /** The eight cards of each seat, before the first one was played. Five of them when it stopped during bidding. */
  hands: [string, string, string, string];
  floor?: string;
  bids: Pick<BidRecord, 'seat' | 'action' | 'suit'>[];
  mode: GameMode | null;
  trump: Suit | null;
  buyer: Seat | null;
  double: DoubleLevel;
  /** `cards` in the order they were played, from `lead` on. No `won` when it was not finished. */
  tricks: { lead: Seat; cards: string; won?: Seat }[];
  projects: { seat: Seat; type: ProjectType }[];
  /** Cards that broke a rule, whether somebody noticed or not. */
  wrong: string;
  qayd?: { by: Seat; valid: boolean };
  /** Missing when the round was not finished. */
  end?: Pick<FinishedRound, 'points' | 'total' | 'outcome'>;
}

const codeOf = ({ rank, suit }: Card): string => (rank === '10' ? 'T' : rank) + suit[0];
export const packCards = (cards: Card[]): string => cards.map(codeOf).join('');

const SUIT_OF: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
export function unpackCards(text: string): Card[] {
  return (text.match(/../g) ?? []).map((code) => {
    const rank = (code[0] === 'T' ? '10' : code[0]) as Rank;
    const suit = SUIT_OF[code[1]];
    return { id: `${rank}-${suit}`, rank, suit };
  });
}

const SEATS: readonly Seat[] = [0, 1, 2, 3];
const endOf = (s: RoundSummary): ReplayRound['end'] => ({
  points: [s.pointsUs, s.pointsThem],
  total: [s.totalUsAfter, s.totalThemAfter],
  outcome: s.outcome,
});

/** The round on the table, or null before its cards are dealt. Holds all four hands: only for matches that are over. */
export function replayOf({ round, history }: MatchState): ReplayRound | null {
  if (!round || round.hands[0].length + round.initialHands[0].length === 0) return null;
  const { summary, floorCard, qaydResult } = round;
  const tricks: ReplayRound['tricks'] = round.completedTricks.map((t) => ({
    // Sawa puts the rest down in the order of the seats, whoever called it
    lead: t.plays[0].seat,
    cards: packCards(t.plays.map((p) => p.card)),
    won: t.winnerSeat,
  }));
  // The last trick is already among the finished ones while everybody still looks at it
  if (round.currentTrick.length > 0 && round.currentTrickIndex >= tricks.length) {
    tricks.push({ lead: round.currentTrick[0].seat, cards: packCards(round.currentTrick.map((p) => p.card)) });
  }
  return {
    n: history.length + (summary ? 0 : 1),
    dealer: round.dealerSeat,
    hands: SEATS.map((s) => packCards(round.initialHands[s].length > 0 ? round.initialHands[s] : round.hands[s])) as ReplayRound['hands'],
    ...(floorCard && { floor: packCards([floorCard]) }),
    bids: round.bids.map(({ seat, action, suit }) => ({ seat, action, ...(suit && { suit }) })),
    mode: round.mode,
    trump: round.trumpSuit,
    buyer: round.buyerSeat,
    double: round.doubleLevel,
    tricks,
    projects: SEATS.flatMap((seat) => round.declaredProjects[seat].map(({ type }) => ({ seat, type }))),
    wrong: packCards(round.violations.map((v) => v.playedCard)),
    ...(qaydResult && { qayd: { by: qaydResult.accuserSeat, valid: qaydResult.valid } }),
    ...(summary && { end: endOf(summary) }),
  };
}
