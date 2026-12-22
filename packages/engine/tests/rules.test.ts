import { describe, expect, it } from 'vitest';
import {
  canClaimSawa,
  chooseBotAction,
  computeRoundSummary,
  createMatchState,
  startMatch,
  sunAbnatToPoints,
  type Card,
  type Rank,
  type RoundState,
  type Seat,
  type SeatPlayer,
  type Suit,
} from '../src/index.js';

const SUITS: Record<string, Suit> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
/** 'AH 10C' -> cards */
const cards = (text: string): Card[] =>
  text.split(' ').map((t) => {
    const suit = SUITS[t.slice(-1)];
    const rank = t.slice(0, -1) as Rank;
    return { id: `${rank}-${suit}`, rank, suit };
  });
const deal = (...hands: [string, string, string, string]) =>
  ({ 0: cards(hands[0]), 1: cards(hands[1]), 2: cards(hands[2]), 3: cards(hands[3]) }) as Record<Seat, Card[]>;
const sawa = (hands: Record<Seat, Card[]>, more: Partial<RoundState> = {}) =>
  canClaimSawa({ hands, mode: 'sun', trumpSuit: null, hokmOpenMode: 'open', trumpBroken: false, ...more }, 0);

describe('Sun points', () => {
  it('rounds to the nearest 10 before doubling, and keeps an exact 5', () => {
    expect(sunAbnatToPoints(67, 63)).toEqual({ us: 14, them: 12 });
    expect(sunAbnatToPoints(66, 64)).toEqual({ us: 14, them: 12 });
    expect(sunAbnatToPoints(65, 65)).toEqual({ us: 13, them: 13 });
    expect(sunAbnatToPoints(75, 55)).toEqual({ us: 15, them: 11 });
  });
});

describe('Baloot when the buyer is judged', () => {
  const round = (abnatUs: number, balootTeam: 'us' | 'them') =>
    computeRoundSummary({
      roundNumber: 1, mode: 'hokm', trumpSuit: 'spades', buyerSeat: 0, buyerTeam: 'us', doubleLevel: 1,
      hokmOpenMode: 'open', abnatUs, abnatThem: 162 - abnatUs, tricksWonUs: 4, tricksWonThem: 4,
      winningProjectsTeam: null, winningProjects: [], allDeclaredProjects: [], balootTeam,
      scoreUsBefore: 0, scoreThemBefore: 0, targetScore: 152,
    });

  it('can save the buyer, or sink them when the opponents hold it', () => {
    expect(round(71, 'us')).toMatchObject({ outcome: 'normal', pointsUs: 9, pointsThem: 9 });
    expect(round(90, 'them')).toMatchObject({ outcome: 'khosara', pointsUs: 0, pointsThem: 18 });
  });
});

describe('Sawa', () => {
  it('accepts a hand whose small cards are good once the high ones pull the suit', () => {
    expect(sawa(deal('AH 7H', 'KH 7C', '8C 9C', 'QH 8D'))).toBe(true);
  });

  it('rejects a hand that loses the lead to its own partner', () => {
    expect(sawa(deal('QC 7C', 'KS QS', 'QH 10C', '10H 9H'))).toBe(false);
  });

  it('knows that trump cannot be led first in closed Hokm', () => {
    const hands = deal('JS AH', '7S 8D', '7C 8C', '9D 7D');
    const hokm = { mode: 'hokm', trumpSuit: 'spades' } as const;
    expect(sawa(hands, hokm)).toBe(true);
    expect(sawa(hands, { ...hokm, hokmOpenMode: 'closed' })).toBe(false);
  });

  it('checks the hardest four-card hands quickly enough for a live server', () => {
    const start = performance.now();
    for (let i = 0; i < 20; i++) sawa(deal('AH AD AC AS', 'KH KD KC KS', 'QH QD QC QS', '7H 7D 7C 7S'));
    expect((performance.now() - start) / 20).toBeLessThan(50);
  });
});

describe('Bots', () => {
  it('decide on a Sawa from what they can see, not from the other hands', () => {
    const bot = (seat: Seat): SeatPlayer => ({ seat, id: `b${seat}`, name: 'b', isBot: true, connected: true });
    const state = createMatchState('T', { 0: bot(0), 1: bot(1), 2: bot(2), 3: bot(3) });
    startMatch(state);
    const round = state.round!;
    // The king is good only because nobody else holds a heart, which the bot cannot know
    const hands = deal('KH', '7C', '8C', '9C');
    Object.assign(round, { hands, mode: 'sun', turnSeat: 0, buyerSeat: 0, buyerTeam: 'us', currentTrick: [], currentTrickIndex: 7 });
    state.phase = 'playing';
    expect(canClaimSawa(round, 0)).toBe(true);
    expect(chooseBotAction(state, 0).kind).toBe('play');
    round.hands = { ...hands, 0: cards('AH') };
    expect(chooseBotAction(state, 0).kind).toBe('sawa');
  });
});
