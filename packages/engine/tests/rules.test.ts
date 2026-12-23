import { describe, expect, it } from 'vitest';
import {
  acceptPendingSawa,
  canClaimSawa,
  challengePendingSawa,
  chooseBotAction,
  claimSawa,
  computeRoundSummary,
  createClientView,
  createDeck,
  createMatchState,
  detectProjects,
  getCurrentTrickWinner,
  getLegalCards,
  projectGamePoints,
  shuffleDeck,
  startMatch,
  sunAbnatToPoints,
  type Card,
  type Rank,
  type RoundState,
  type Seat,
  type SeatPlayer,
  type Suit,
  type TrickPlay,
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
  canClaimSawa({ hands, mode: 'sun', trumpSuit: null, hokmOpenMode: 'open', ...more }, 0);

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

describe('the projects on the result sheet', () => {
  const run = cards('7H 8H 9H');
  const mine = { type: 'sira', seat: 0, cards: run, abnat: 20 } as unknown as Parameters<typeof computeRoundSummary>[0]['winningProjects'][number];
  const listed = (more: Partial<Parameters<typeof computeRoundSummary>[0]>) =>
    computeRoundSummary({
      roundNumber: 1, mode: 'hokm', trumpSuit: 'spades', buyerSeat: 0, buyerTeam: 'us', doubleLevel: 1,
      hokmOpenMode: 'open', abnatUs: 81, abnatThem: 81, tricksWonUs: 4, tricksWonThem: 4,
      winningProjectsTeam: 'us', winningProjects: [mine], allDeclaredProjects: [mine], balootTeam: null,
      scoreUsBefore: 0, scoreThemBefore: 0, targetScore: 152, ...more,
    }).projectItems.map((p) => p.team);

  it('go to whoever is paid for them', () => {
    expect(listed({})).toEqual(['us']);
    expect(listed({ tricksWonUs: 0, tricksWonThem: 8 })).toEqual([]);
    expect(listed({ tricksWonUs: 8, tricksWonThem: 0 })).toEqual(['us']);
    const qaydResult = { valid: true, accuserTeam: 'them' } as never;
    expect(listed({ forcedOutcome: 'qayd_valid', qaydResult })).toEqual(['them']);
  });
});

describe('Sawa', () => {
  it('accepts a hand whose small cards are good once the high ones pull the suit', () => {
    expect(sawa(deal('AH 7H', 'KH 7C', '8C 9C', 'QH 8D'))).toBe(true);
  });

  it('rejects a hand that loses the lead to its own partner', () => {
    expect(sawa(deal('QC 7C', 'KS QS', 'QH 10C', '10H 9H'))).toBe(false);
  });

  it('knows that trump cannot be led in closed Hokm while another suit is held', () => {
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

  it('judges a full hand', () => {
    const top = deal('AH 10H KH QH JH 9H 8H 7H', 'AS 10S KS QS AD 10D KD QD', 'JS 9S 8S 7S JD 9D 8D 7D', 'AC 10C KC QC JC 9C 8C 7C');
    expect(sawa(top)).toBe(true);
    expect(sawa(top, { mode: 'hokm', trumpSuit: 'spades' })).toBe(false); // cut at once
    expect(sawa(top, { mode: 'hokm', trumpSuit: 'hearts', hokmOpenMode: 'closed' })).toBe(true); // nothing else to lead

    const lowClub = deal('AH 10H KH QH JH 9H 8H 7C', 'AS 10S KS QS AD 10D KD QD', 'JS 9S 8S 7S JD 9D 8D 7D', 'AC 10C KC QC JC 9C 8C 7H');
    expect(sawa(lowClub)).toBe(false); // seat 3 keeps a club to the end
  });

  it('agrees with trying every continuation', () => {
    /** The rule itself, written the plain way. */
    const bruteForce = (round: Parameters<typeof canClaimSawa>[0]): boolean => {
      const { mode, trumpSuit, hokmOpenMode } = round;
      const wins = (hands: Record<Seat, Card[]>, lead: Seat, plays: TrickPlay[]): boolean => {
        if (plays.length === 4) {
          const { seat } = getCurrentTrickWinner(plays, mode!, trumpSuit)!;
          return seat % 2 === 0 && (hands[seat].length === 0 || wins(hands, seat, []));
        }
        const s = ((lead + plays.length) % 4) as Seat;
        const { legalCards } = getLegalCards(hands[s], s, plays, mode!, trumpSuit, hokmOpenMode);
        const next = (card: Card) =>
          wins({ ...hands, [s]: hands[s].filter((c) => c !== card) }, lead, [...plays, { seat: s, card }]);
        return s === 0 ? legalCards.some(next) : legalCards.every(next);
      };
      return wins(round.hands, 0, []);
    };

    let seed = 7;
    const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const strong = (c: Card) => ['A', '10', 'K', 'J'].includes(c.rank);
    const seen = { true: 0, false: 0 };
    for (let i = 0; i < 1500; i++) {
      const n = 1 + (i % 3);
      const deck = shuffleDeck(createDeck(), rng);
      // Mostly strong callers, or nearly every hand would lose at once
      if (i % 4) deck.sort((a, b) => Number(strong(b)) - Number(strong(a)));
      const mine = deck.splice(0, n);
      const rest = shuffleDeck(deck, rng);
      const hands = { 0: mine, 1: rest.slice(0, n), 2: rest.slice(n, 2 * n), 3: rest.slice(2 * n, 3 * n) } as Record<Seat, Card[]>;
      const round = {
        hands,
        ...(i % 5 < 2 ? { mode: 'sun', trumpSuit: null } as const : { mode: 'hokm', trumpSuit: 'spades' } as const),
        hokmOpenMode: i % 5 === 4 ? 'closed' as const : 'open' as const,
      };
      const expected = bruteForce(round);
      seen[`${expected}`]++;
      expect(canClaimSawa(round, 0), JSON.stringify(round)).toBe(expected);
    }
    expect(Math.min(seen.true, seen.false)).toBeGreaterThan(100);
  });

  it('stays quick on the slowest full hands found', () => {
    const start = performance.now();
    const hokm = { mode: 'hokm', trumpSuit: 'spades' } as const;
    sawa(deal('10H 9H JS 10C 9S AH 10S QS', 'JD KH 8C 8H KC 7D KD JH', 'AS 10D KS JC AC 7S 8S 9D', '8D QC AD 7C 9C QD 7H QH'), hokm);
    sawa(deal('8H 10S AD QS AH QC JD 9S', 'KD 7C 7D KC 9D QH 9C KH', 'JH 7S AC JS KS 10H 8S AS', 'JC 7H QD 8D 8C 10D 10C 9H'));
    expect(performance.now() - start).toBeLessThan(1500); // about 200 ms, with room for a busy machine
  });
});

describe('Sawa on the first lead (Free mode)', () => {
  /** Seat 0 leads the first trick with all 8 cards. */
  const start = (hands: Record<Seat, Card[]>, more: Partial<RoundState>) => {
    const player = (seat: Seat): SeatPlayer => ({ seat, id: `p${seat}`, name: 'p', isBot: false, connected: true });
    const state = createMatchState('T', { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, { ruleMode: 'qayd', enableDeckCut: false });
    startMatch(state);
    const round = state.round!;
    Object.assign(round, { hands, mode: 'sun', turnSeat: 0, currentTrickLead: 0, buyerSeat: 0, buyerTeam: 'us', ...more });
    for (const s of [0, 1, 2, 3] as Seat[]) {
      round.initialHands[s] = [...hands[s]];
      round.availableProjects[s] = detectProjects(hands[s], round.mode!, s);
    }
    state.phase = 'playing';
    state.callouts = [];
    return state;
  };
  const RUN = ['AH 10H KH QH JH 9H 8H 7H', 'AS 10S KS QS AD 10D KD QD', 'JS 9S 8S 7S JD 9D 8D 7D', 'AC 10C KC QC JC 9C 8C 7C'] as const;

  it('takes all 8 tricks and still counts the projects and the Baloot', () => {
    const state = start(deal(...RUN), { mode: 'hokm', trumpSuit: 'hearts', balootHolderSeat: 0, dealerSeat: 3 });
    const before = createClientView(state, 1).round!;
    expect(before.revealedHands).toEqual({});
    expect(before.canClaimSawaNow).toBe(false);

    expect(claimSawa(state, 0)).toEqual({ ok: true, pending: true });
    expect(state.callouts.map((c) => c.kind)).toEqual(['sawa']); // projects are not called out
    expect(createClientView(state, 1).round!.revealedHands[0]).toHaveLength(8);
    expect(acceptPendingSawa(state).ok).toBe(true);

    const round = state.round!;
    expect(round.completedTricks).toHaveLength(8);
    expect(round.completedTricks.every((t) => t.winnerSeat === 0)).toBe(true);
    expect(new Set(round.completedTricks.flatMap((t) => t.plays.map((p) => p.card.id))).size).toBe(32);
    // Seat 0's 100 equals seat 3's and wins by bid order, so the team keeps 100 + 3 Siras: 16.
    // Kaboot 25 + projects 16 + Baloot 2
    expect(round.winningProjectsTeam).toBe('us');
    expect(round.summary).toMatchObject({
      outcome: 'kaboot', abnatUs: 162, abnatThem: 0, projectPointsUs: 16, balootPointsUs: 2, pointsUs: 43, pointsThem: 0,
    });
  });

  it('keeps what a seat already declared', () => {
    const state = start(deal(...RUN), {});
    const [first] = state.round!.availableProjects[3];
    state.round!.declaredProjects[3] = [first];
    claimSawa(state, 0);
    expect(state.round!.declaredProjects[3]).toEqual([first]);
    expect(state.round!.declaredProjects[0]).toEqual(state.round!.availableProjects[0]);
  });

  it('gives the round and every project to whoever is right about a challenge', () => {
    const hands = (last: string) =>
      deal(`AH KH QH 10H AS 10S AD ${last}`, '7S 8S 9S 7D 8D 9D 7C 8C', '7H 8H JH JS QS QD KD JC', `9H KS JD 10D 9C QC KC ${last === 'AC' ? '10C' : 'AC'}`);
    for (const [last, valid] of [['AC', false], ['10C', true]] as const) {
      const state = start(hands(last), {});
      const projects = Object.values(state.round!.availableProjects).flat();
      expect(projects.length).toBeGreaterThan(0);
      claimSawa(state, 0);
      const res = challengePendingSawa(state, 1);
      expect(res.result).toMatchObject({ valid, violationType: 'WRONG_SAWA' });
      const points = 26 + projects.reduce((sum, p) => sum + projectGamePoints(p, 'sun'), 0);
      expect(state.round!.summary).toMatchObject(valid ? { pointsUs: 0, pointsThem: points } : { pointsUs: points, pointsThem: 0 });
    }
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
