import { describe, expect, it } from 'vitest';
import {
  chooseBotAction,
  createCard,
  createClientView,
  createMatchState,
  finishKasho,
  isKashoForced,
  getAllowedBidActions,
  placeBid,
  playCard,
  startMatch,
  startRound,
  teamOf,
} from '../src/index.js';
import type { BidActionType, MatchState, Rank, Seat, SeatPlayer, Suit } from '../src/index.js';

const SEATS: Seat[] = [0, 1, 2, 3];
const order = (dealer: Seat, seat: Seat) => (seat - dealer + 3) % 4;

function makeState(dealer: Seat, ruleMode: 'qayd' | 'guided' = 'qayd'): MatchState {
  const players = Object.fromEntries(
    SEATS.map((s) => [s, { seat: s, id: `p${s}`, name: `p${s}`, isBot: false, connected: true }])
  ) as Record<Seat, SeatPlayer>;
  const state = createMatchState('bid', players, { ruleMode, enableDeckCut: false });
  startMatch(state, () => 0.42);
  startRound(state, dealer, () => 0.42);
  return state;
}

/** Everyone before `caller` (and, for a live Hokm, everyone asked before them) passes. */
function callSun(state: MatchState, caller: Seat, hokmBy: Seat | null, round: 1 | 2): void {
  const r = () => state.round!;
  const pass = () => expect(placeBid(state, r().turnSeat, 'pass').ok).toBe(true);
  while (r().biddingRound < round) pass();
  if (hokmBy !== null) {
    while (r().turnSeat !== hokmBy) pass();
    expect(placeBid(state, hokmBy, round === 1 ? 'hokm' : 'hokm2').ok).toBe(true);
  }
  while (r().turnSeat !== caller) pass();
  expect(placeBid(state, caller, 'sun').ok).toBe(true);
}

/** Every dealer x round x caller, over a fresh auction and over every other seat's live Hokm. */
function eachCase(fn: (dealer: Seat, caller: Seat, hokmBy: Seat | null, round: 1 | 2) => void) {
  for (const dealer of SEATS)
    for (const round of [1, 2] as const)
      for (const caller of SEATS)
        for (const hokmBy of [null, ...SEATS.filter((s) => s !== caller)])
          fn(dealer, caller, hokmBy, round);
}

describe('قبلك follows bid order', () => {
  it('asks every earlier opponent, highest priority first, and nobody else', () => {
    let cases = 0;
    eachCase((dealer, caller, hokmBy, round) => {
      const state = makeState(dealer);
      callSun(state, caller, hokmBy, round);
      const asked: Seat[] = [];
      while (state.round!.biddingPhase === 'qablak') {
        const seat = state.round!.turnSeat;
        asked.push(seat);
        for (const s of SEATS) {
          if (s !== seat) expect(getAllowedBidActions(state, s).actions).toEqual([]);
        }
        expect(placeBid(state, seat, 'pass').ok).toBe(true);
      }
      const expected = SEATS.filter(
        (s) => teamOf(s) !== teamOf(caller) && order(dealer, s) < order(dealer, caller)
      ).sort((a, b) => order(dealer, a) - order(dealer, b));
      expect(asked).toEqual(expected);
      expect(state.round!.buyerSeat).toBe(caller);
      expect(state.phase).toBe('playing');
      cases++;
    });
    expect(cases).toBe(128);
  });

  it('gives the buy to the best-placed taker for every combination of takers', () => {
    eachCase((dealer, caller, hokmBy, round) => {
      for (let mask = 0; mask < 16; mask++) {
        const state = makeState(dealer);
        callSun(state, caller, hokmBy, round);
        const asked: Seat[] = [];
        let holder = caller;
        while (state.round!.biddingPhase === 'qablak') {
          const seat = state.round!.turnSeat;
          expect(asked).not.toContain(seat); // never asked twice
          expect(order(dealer, seat)).toBeLessThan(order(dealer, holder));
          asked.push(seat);
          const takes = Boolean(mask & (1 << seat));
          expect(placeBid(state, seat, takes ? 'qablak' : 'pass').ok).toBe(true);
          if (takes) holder = seat;
        }
        expect(state.round!.buyerSeat).toBe(holder);
        expect(SEATS.every((s) => state.round!.hands[s].length === 8)).toBe(true);
      }
    });
  });
});

describe('كاشو', () => {
  const low = (...c: [Suit, Rank][]) => c.map(([s, r]) => createCard(s, r));
  const KASHO = () =>
    low(['spades', '7'], ['spades', '8'], ['hearts', '9'], ['clubs', '7'], ['diamonds', '9']);

  it('redeals with the same dealer and unchanged scores', () => {
    const state = makeState(0);
    state.scoreUs = 40;
    state.scoreThem = 22;
    const { roundNumber, dealNumber } = state.round!;
    expect(placeBid(state, 1, 'pass').ok).toBe(true);
    state.round!.hands[2] = KASHO();
    expect(getAllowedBidActions(state, 2).actions).toContain('kasho');
    expect(getAllowedBidActions(state, 3).actions).toEqual([]);
    expect(chooseBotAction(state, 2)).toEqual({ kind: 'bid', action: 'kasho' });
    expect(placeBid(state, 2, 'kasho').ok).toBe(true);

    // The cards lie open first, and nobody can do anything until they were seen
    expect(state.phase).toBe('kasho');
    for (const s of SEATS) {
      const view = createClientView(state, s).round!;
      expect(view.revealedHands).toEqual({ 2: KASHO() });
      expect(view.allowedBidding.actions).toEqual([]);
      expect(placeBid(state, s, 'sun').ok).toBe(false);
      expect(placeBid(state, s, 'kasho').ok).toBe(false);
      expect(chooseBotAction(state, s)).toEqual({ kind: 'none' });
    }
    expect(state.round!.bids.at(-1)).toMatchObject({ seat: 2, action: 'kasho' });
    expect(finishKasho(state).ok).toBe(true);
    expect(finishKasho(state).ok).toBe(false);
    const r = state.round!;
    expect(r.kashoSeat).toBeNull();
    expect(createClientView(state, 0).round!.revealedHands).toEqual({});
    expect(state.phase).toBe('bidding_r1');
    expect([r.dealerSeat, r.turnSeat, r.roundNumber]).toEqual([0, 1, roundNumber]);
    expect(r.dealNumber).toBe(dealNumber + 1);
    expect(r.bids).toEqual([]);
    expect([state.scoreUs, state.scoreThem]).toEqual([40, 22]);
  });

  it('is refused with any higher card, out of turn, after a first pass, and in round 2', () => {
    const state = makeState(0);
    state.round!.hands[1] = [...KASHO().slice(0, 4), createCard('hearts', '10')];
    expect(placeBid(state, 1, 'kasho').ok).toBe(false);
    state.round!.hands[2] = KASHO();
    expect(placeBid(state, 2, 'kasho').ok).toBe(false);

    // Whoever passes with such a hand has given the right away
    const passed = makeState(0);
    passed.round!.hands[1] = KASHO();
    expect(placeBid(passed, 1, 'pass').ok).toBe(true);
    expect(placeBid(passed, 1, 'kasho').ok).toBe(false);
    placeBid(passed, 2, 'hokm');
    placeBid(passed, 3, 'pass');
    placeBid(passed, 0, 'pass');
    expect(passed.round).toMatchObject({ biddingPhase: 'hokm_ask', turnSeat: 1 });
    expect(getAllowedBidActions(passed, 1).actions).not.toContain('kasho');
    expect(placeBid(passed, 1, 'kasho').ok).toBe(false);

    const r2 = makeState(0);
    for (const s of [1, 2, 3, 0] as Seat[]) placeBid(r2, s, 'pass');
    r2.round!.hands[1] = KASHO();
    expect(placeBid(r2, 1, 'kasho').ok).toBe(false);
  });
});

describe('كاشو, again and again', () => {
  const low = (suit: Suit, ...ranks: Rank[]) => ranks.map((r) => createCard(suit, r));

  it('goes to the first of two in the order of bidding, and may be called by anyone, the dealer too', () => {
    const state = makeState(0);
    state.round!.hands[1] = [...low('spades', '7', '8', '9'), ...low('hearts', '7', '8')];
    state.round!.hands[2] = [...low('clubs', '7', '8', '9'), ...low('diamonds', '7', '8')];
    expect(placeBid(state, 2, 'kasho').ok).toBe(false);
    expect(placeBid(state, 1, 'kasho').ok).toBe(true);
    expect(Object.keys(createClientView(state, 0).round!.revealedHands)).toEqual(['1']);
    finishKasho(state, () => 0.42);

    for (const s of [1, 2, 3] as Seat[]) expect(placeBid(state, s, 'pass').ok).toBe(true);
    state.round!.hands[0] = [...low('clubs', '7', '8', '9'), ...low('diamonds', '7', '8')];
    expect(placeBid(state, 0, 'kasho').ok).toBe(true);
    finishKasho(state, () => 0.42);
    expect(state.round).toMatchObject({ dealerSeat: 0, turnSeat: 1, roundNumber: 1, bids: [] });
    expect(state.history).toEqual([]);
  });

  const KASHO = () => [...low('spades', '7', '8', '9'), ...low('hearts', '7', '8')];

  /** Only كاشو is possible, and the player is not asked: the server calls it. */
  const callsItself = (state: MatchState, seat: Seat) => {
    expect(state.round!.turnSeat).toBe(seat);
    expect(isKashoForced(state, seat)).toBe(true);
    expect(createClientView(state, seat).round!.allowedBidding.actions).toEqual([]);
    expect(placeBid(state, seat, 'pass').ok).toBe(false);
    expect(placeBid(state, seat, 'sun').ok).toBe(false);
    expect(chooseBotAction(state, seat)).toEqual({ kind: 'bid', action: 'kasho' });
    expect(placeBid(state, seat, 'kasho').ok).toBe(true);
    expect(state.phase).toBe('kasho');
  };

  it('calls itself when an opponent bought صن, أشكل or حكم', () => {
    for (const buy of ['sun', 'ashkal'] as const) {
      const state = makeState(1);
      state.round!.floorCard = createCard('hearts', 'K');
      for (const s of [2, 3] as Seat[]) placeBid(state, s, 'pass');
      state.round!.hands[1] = KASHO();
      expect(placeBid(state, 0, buy).ok).toBe(true);
      callsItself(state, 1);
      finishKasho(state);
      expect(state.round).toMatchObject({ dealerSeat: 1, dealNumber: 3, mode: null, buyerSeat: null, bids: [] });
    }
    const hokm = makeState(0);
    hokm.round!.hands[2] = KASHO();
    placeBid(hokm, 1, 'hokm');
    callsItself(hokm, 2);
  });

  it('is a choice when the partner bought, and the purchase goes on after a pass', () => {
    const sun = makeState(0);
    sun.round!.hands[3] = KASHO();
    placeBid(sun, 1, 'sun');
    expect(sun.round).toMatchObject({ biddingPhase: 'kasho_ask', turnSeat: 3 });
    expect(isKashoForced(sun, 3)).toBe(false);
    expect(createClientView(sun, 3).round!.allowedBidding.actions).toEqual(['pass', 'kasho']);
    expect(placeBid(sun, 3, 'sun').ok).toBe(false);
    expect(chooseBotAction(sun, 3)).toEqual({ kind: 'bid', action: 'pass' }); // a computer leaves its partner the purchase
    expect(placeBid(sun, 3, 'pass').ok).toBe(true);
    expect(sun).toMatchObject({ phase: 'playing', round: { mode: 'sun', buyerSeat: 1, kashoAsk: null } });
    expect(SEATS.map((s) => sun.round!.hands[s].length)).toEqual([8, 8, 8, 8]);

    const hokm = () => {
      const state = makeState(0);
      state.round!.hands[3] = KASHO();
      placeBid(state, 1, 'hokm');
      return state;
    };
    const asked = hokm();
    placeBid(asked, 2, 'pass');
    expect(getAllowedBidActions(asked, 3).actions).toEqual(expect.arrayContaining(['pass', 'sun', 'kasho']));
    expect(placeBid(asked, 3, 'kasho').ok).toBe(true);

    // The opponents' دبل does not make it theirs: my partner is still the buyer
    const doubled = hokm();
    expect(placeBid(doubled, 2, 'double').ok).toBe(true);
    expect(doubled.round).toMatchObject({ biddingPhase: 'kasho_ask', turnSeat: 3, doubleLevel: 1 });
    expect(getAllowedBidActions(doubled, 3).actions).toEqual(['pass', 'kasho']);
    expect(placeBid(doubled, 3, 'pass').ok).toBe(true);
    expect(doubled).toMatchObject({ phase: 'doubling', round: { biddingPhase: 'double_open_choice', doublerSeat: 2, doubleTurnSeat: 2, doubleLevel: 2, buyerSeat: 1 } });
  });

  it('calls itself when my partner doubles the حكم of an opponent before my turn', () => {
    const state = makeState(0);
    state.round!.hands[0] = KASHO();
    placeBid(state, 1, 'hokm');
    placeBid(state, 2, 'double');
    callsItself(state, 0);
  });

  it('skips the question to the partner when an opponent of the buyer has one too, and never asks who spoke', () => {
    const state = makeState(0);
    state.round!.hands[3] = KASHO();
    state.round!.hands[0] = [...low('clubs', '7', '8', '9'), ...low('diamonds', '7', '8')];
    placeBid(state, 1, 'sun');
    callsItself(state, 0);

    const spoke = makeState(0);
    spoke.round!.hands[1] = KASHO();
    placeBid(spoke, 1, 'pass');
    placeBid(spoke, 2, 'sun');
    expect(spoke.round!.biddingPhase).not.toBe('kasho_ask');
  });

  it('is a choice: such a hand may also buy', () => {
    const state = makeState(0);
    state.round!.hands[1] = [...low('spades', '7', '8', '9'), ...low('hearts', '7', '8')];
    expect(getAllowedBidActions(state, 1).actions).toEqual(expect.arrayContaining(['pass', 'hokm', 'sun', 'kasho']));
    expect(placeBid(state, 1, 'sun').ok).toBe(true);
  });
});

describe('every advertised bid is accepted, and every auction ends', () => {
  it('survives 3000 random auctions', () => {
    let seed = 7;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 3000; i++) {
      const state = makeState(SEATS[i % 4]);
      state.scoreUs = i % 3 === 0 ? 120 : 10;
      let steps = 0;
      while (state.phase !== 'playing' && steps++ < 400) {
        if (state.phase === 'kasho') {
          finishKasho(state, rng);
          continue;
        }
        const seat =
          state.phase === 'doubling' ? state.round!.doubleTurnSeat! : state.round!.turnSeat;
        const { actions, suits } = getAllowedBidActions(state, seat);
        expect(actions.length).toBeGreaterThan(0);
        const action: BidActionType = actions[Math.floor(rng() * actions.length)];
        const suit = suits[Math.floor(rng() * suits.length)];
        expect(placeBid(state, seat, action, suit, rng).ok).toBe(true);
      }
      const r = state.round!;
      expect(state.phase).toBe('playing');
      expect(new Set(SEATS.flatMap((s) => r.hands[s].map((c) => c.id))).size).toBe(32);
      expect(r.mode === 'sun' ? r.trumpSuit === null : r.trumpSuit !== null).toBe(true);
      if (r.doublerSeat !== null) expect(teamOf(r.doublerSeat)).not.toBe(r.buyerTeam);
    }
  });
});

describe('إكة and hidden information', () => {
  const hokm = (ruleMode: 'qayd' | 'guided') => {
    const state = makeState(0, ruleMode);
    state.round!.floorCard = createCard('hearts', '7');
    placeBid(state, 1, 'hokm');
    for (const s of [2, 3, 0] as Seat[]) placeBid(state, s, 'pass');
    placeBid(state, 1, 'confirm_hokm');
    state.round!.hands[1] = [createCard('spades', 'A'), createCard('spades', '10'), createCard('clubs', '7')];
    return state;
  };
  const ekkaCalls = (state: MatchState) => state.callouts.filter((c) => c.kind === 'ekka').length;
  /** The Ace of spades went in an earlier trick. */
  const acePlayed = (state: MatchState) => {
    const r = state.round!;
    r.hands[1].shift();
    r.completedTricks.push({ index: 0, leadSeat: 1, plays: [{ seat: 1, card: createCard('spades', 'A') }], winnerSeat: 1, abnat: 11 });
    r.currentTrickIndex = 1;
    return state;
  };

  it('is automatic in Limited and never automatic in Free', () => {
    const guided = acePlayed(hokm('guided'));
    expect(playCard(guided, 1, '10-spades').ok).toBe(true);
    expect(ekkaCalls(guided)).toBe(1);
    const free = acePlayed(hokm('qayd'));
    expect(playCard(free, 1, '10-spades', { autoEkka: true } as never).ok).toBe(true);
    expect(ekkaCalls(free)).toBe(0);
  });

  it('is never said on a plain Ace, in either mode', () => {
    for (const mode of ['guided', 'qayd'] as const) {
      const state = hokm(mode);
      expect(playCard(state, 1, 'A-spades', { declareEkka: true }).ok).toBe(true);
      expect(ekkaCalls(state)).toBe(0);
      expect(state.round!.currentTrick[0].declaredEkka).toBe(false);
      expect(state.round!.violations).toEqual([]);
    }
  });

  it('is still wrong on a trump, the Ace included', () => {
    const state = hokm('qayd');
    state.round!.hands[1] = [createCard('hearts', 'A')];
    expect(playCard(state, 1, 'A-hearts', { declareEkka: true }).ok).toBe(true);
    expect(ekkaCalls(state)).toBe(1);
    expect(state.round!.violations.map((v) => v.type)).toEqual(['WRONG_EKKA']);
  });

  it('is offered only to a hand with something to announce', () => {
    const state = hokm('qayd');
    const offered = () => createClientView(state, 1).round!.canDeclareEkkaNow;
    expect(offered()).toBe(true);
    state.round!.hands[1] = [createCard('spades', 'A'), createCard('clubs', 'A')];
    expect(offered()).toBe(false);
    state.round!.hands[1].push(createCard('hearts', 'A')); // trump
    expect(offered()).toBe(true);
  });

  it('is declared by a bot on a good 10, not on an Ace', () => {
    const state = hokm('qayd');
    state.round!.hands[1] = [createCard('spades', 'A'), createCard('clubs', '7')];
    expect(chooseBotAction(state, 1)).toEqual({ kind: 'play', cardId: 'A-spades', declareEkka: false });
    acePlayed(state);
    state.round!.hands[1] = [createCard('spades', '10'), createCard('clubs', '7')];
    // The trumps are gone too, so the 10 cannot be cut
    state.round!.completedTricks[0].plays.push(
      ...(['7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as Rank[]).map((r) => ({ seat: 2 as Seat, card: createCard('hearts', r) }))
    );
    expect(chooseBotAction(state, 1)).toEqual({ kind: 'play', cardId: '10-spades', declareEkka: true });
  });

  it('hides other seats project cards and the Baloot holder until they are public', () => {
    const state = hokm('qayd');
    const r = state.round!;
    const project = {
      id: 'x', type: 'sira' as const, seat: 3 as Seat, abnat: 20, isFourOfAKind: false, topRankOrder: 7,
      cards: [createCard('spades', 'Q'), createCard('spades', 'K'), createCard('spades', 'A')],
    };
    r.declaredProjects[3] = [project];
    r.winningProjects = [project];
    r.balootHolderSeat = 3;
    r.balootDeclaredCount = 1;
    const other = createClientView(state, 0).round!;
    expect(other.declaredProjects[3]).toEqual([]);
    expect(other.winningProjects).toEqual([]);
    expect([other.balootHolderSeat, other.balootDeclaredCount]).toEqual([null, 0]);
    const own = createClientView(state, 3).round!;
    expect(own.declaredProjects[3]).toHaveLength(1);
    expect(own.balootHolderSeat).toBe(3);
    r.placedProjectSeats = [3];
    r.balootDeclaredCount = 2;
    const later = createClientView(state, 0).round!;
    expect(later.winningProjects).toHaveLength(1);
    expect(later.balootHolderSeat).toBe(3);
  });
});

describe('Doubling a second Hokm after its suit is named', () => {
  /** Seat 1 buys a second Hokm over a spades floor card, nobody doubles, and hearts are named. */
  const named = () => {
    const state = makeState(0);
    state.round!.floorCard = createCard('spades', 'J');
    for (const s of [1, 2, 3, 0] as Seat[]) expect(placeBid(state, s, 'pass').ok).toBe(true);
    expect(placeBid(state, 1, 'hokm2').ok).toBe(true);
    for (const s of [2, 3, 0] as Seat[]) expect(placeBid(state, s, 'pass').ok).toBe(true);
    expect(placeBid(state, 1, 'name_suit', 'hearts').ok).toBe(true);
    return state;
  };

  it('asks both opponents, never the buyer or their partner', () => {
    const state = named();
    expect(state.phase).toBe('doubling');
    expect(createClientView(state, 2).round!.trumpSuit).toBe('hearts');
    expect(getAllowedBidActions(state, 2).actions).toEqual(['double', 'pass']);
    expect(placeBid(state, 1, 'double').ok).toBe(false);
    expect(placeBid(state, 3, 'double').ok).toBe(false);
    expect(placeBid(state, 2, 'pass').ok).toBe(true);
    expect(getAllowedBidActions(state, 0).actions).toEqual(['double', 'pass']);
    expect(placeBid(state, 0, 'pass').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!).toMatchObject({ mode: 'hokm', trumpSuit: 'hearts', buyerSeat: 1, doubleLevel: 1 });
    expect(state.round!.hands[0]).toHaveLength(8);
  });

  it('goes up to قهوة like any Hokm and keeps the named suit', () => {
    const state = named();
    expect(placeBid(state, 2, 'pass').ok).toBe(true);
    expect(placeBid(state, 0, 'double').ok).toBe(true);
    expect(placeBid(state, 0, 'hokm_close').ok).toBe(true);
    expect(getAllowedBidActions(state, 1)).toEqual({ actions: ['triple', 'pass'], suits: [] });
    expect(placeBid(state, 1, 'triple').ok).toBe(true);
    expect(placeBid(state, 0, 'four').ok).toBe(true);
    expect(placeBid(state, 0, 'hokm_open').ok).toBe(true);
    expect(placeBid(state, 1, 'qahwa').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!).toMatchObject({ trumpSuit: 'hearts', buyerSeat: 1, doublerSeat: 0, doubleLevel: 'gahwa' });
  });

  it('stays closed at x2 when the buyer passes', () => {
    const state = named();
    expect(placeBid(state, 2, 'double').ok).toBe(true);
    expect(placeBid(state, 2, 'hokm_close').ok).toBe(true);
    expect(placeBid(state, 1, 'pass').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!).toMatchObject({ trumpSuit: 'hearts', doubleLevel: 2, hokmOpenMode: 'closed' });
  });

  it('is not asked again when somebody doubled before the suit was named', () => {
    const state = makeState(0);
    state.round!.floorCard = createCard('spades', 'J');
    for (const s of [1, 2, 3, 0] as Seat[]) placeBid(state, s, 'pass');
    placeBid(state, 1, 'hokm2');
    placeBid(state, 2, 'double');
    placeBid(state, 2, 'hokm_open');
    expect(placeBid(state, 1, 'name_suit', 'hearts').ok).toBe(true);
    expect(state.phase).toBe('playing');
  });

  it('computer players answer it', () => {
    const state = named();
    let turns = 0;
    while (state.phase === 'doubling') {
      const d = chooseBotAction(state, state.round!.doubleTurnSeat!);
      expect(d.kind).toBe('bid');
      if (d.kind === 'bid') expect(placeBid(state, state.round!.doubleTurnSeat!, d.action, d.suit).ok).toBe(true);
      expect(++turns).toBeLessThan(9);
    }
    expect(state.phase).toBe('playing');
  });
});
