import { describe, expect, it } from 'vitest';
import {
  RANK_NAMES_AR,
  SAWA_MAX_CARDS_ERROR_AR,
  acceptPendingSawa,
  finishKasho,
  canBidAshkal,
  cancelQayd,
  challengePendingSawa,
  chooseBotAction,
  claimSawa,
  compareProjects,
  computeRoundSummary,
  createCard,
  createClientView,
  createMatchState,
  cutDeck,
  declareProjects,
  detectProjects,
  dismissQaydVerdict,
  evaluateCardPlay,
  finalizePendingLastTrick,
  getAllowedBidActions,
  hasBaloot,
  hokmAbnatToPoints,
  matchDeclaredCountsToHand,
  openQayd,
  performDeckCut,
  placeBid,
  placeDoubleAction,
  playCard,
  proceedAfterRound,
  resolveDeclaredProjects,
  startMatch,
  startRound,
  submitQaydClaim,
  submitWrongEkkaQayd,
  sunAbnatToPoints,
} from '../src/index.js';
import type { MatchState, Seat, SeatPlayer, Suit } from '../src/index.js';

function makePlayers(): Record<Seat, SeatPlayer> {
  return {
    0: { seat: 0, id: 'p0', name: 'أنت', isBot: false, connected: true },
    1: { seat: 1, id: 'p1', name: 'أبو فهد', isBot: true, connected: true },
    2: { seat: 2, id: 'p2', name: 'خويك', isBot: true, connected: true },
    3: { seat: 3, id: 'p3', name: 'أبو سعد', isBot: true, connected: true },
  };
}

/** Passes every open Qablak offer until the buy settles. */
function declineQablak(state: MatchState): void {
  while (state.round!.biddingPhase === 'qablak') {
    expect(placeBid(state, state.round!.turnSeat, 'pass').ok).toBe(true);
  }
}

describe('Kammelhom Baloot Engine — Cutting & Legal Moves (القطع والتعلية)', () => {
  it('forces cutting (القطع) when opponent is winning in Hokm and player has trump', () => {
    const hand = [createCard('spades', '8'), createCard('hearts', '7')];
    const trick = [
      { seat: 1 as Seat, card: createCard('diamonds', 'A') }, // opponent leads diamonds
    ];
    const res = evaluateCardPlay(
      hand,
      createCard('hearts', '7'), // tried to discard instead of cutting with spades
      2,
      trick,
      'hokm',
      'spades',
      'open'
    );
    expect(res.isLegal).toBe(false);
    expect(res.violationType).toBe('NO_TRUMP_CUT');
  });

  it('allows free discard (التهريب) when partner is currently winning the trick', () => {
    const hand = [createCard('spades', 'J'), createCard('hearts', '7')];
    const trick = [
      { seat: 0 as Seat, card: createCard('diamonds', 'A') }, // partner (seat 0) winning
      { seat: 1 as Seat, card: createCard('diamonds', '7') },
    ];
    const res = evaluateCardPlay(
      hand,
      createCard('hearts', '7'),
      2, // seat 2 is partner of seat 0
      trick,
      'hokm',
      'spades',
      'open'
    );
    expect(res.isLegal).toBe(true);
  });

  it('forces over-trumping (التعلية) when holding a higher trump than opponent cut', () => {
    const hand = [createCard('spades', 'J'), createCard('spades', '7'), createCard('hearts', '8')];
    const trick = [
      { seat: 0 as Seat, card: createCard('diamonds', 'A') },
      { seat: 1 as Seat, card: createCard('spades', '9') }, // opponent cut with 9 of trump
    ];
    // Playing 7 of spades instead of J of spades violates over-trump
    const res = evaluateCardPlay(
      hand,
      createCard('spades', '7'),
      2,
      trick,
      'hokm',
      'spades',
      'open'
    );
    expect(res.isLegal).toBe(false);
    expect(res.violationType).toBe('NO_OVERTRUMP');
  });

  it('allows free discard when void and cannot beat opponent trump (مكسور)', () => {
    const hand = [createCard('spades', '7'), createCard('hearts', '8')];
    const trick = [
      { seat: 0 as Seat, card: createCard('diamonds', 'A') },
      { seat: 1 as Seat, card: createCard('spades', 'J') }, // J is highest trump
    ];
    const res = evaluateCardPlay(
      hand,
      createCard('hearts', '8'),
      2,
      trick,
      'hokm',
      'spades',
      'open'
    );
    expect(res.isLegal).toBe(true);
  });

  it('enforces closed Hokm lead restriction (الحكم المقفول) all round, unless only trump is left', () => {
    const hand = [createCard('spades', 'J'), createCard('hearts', 'A')];
    const res = evaluateCardPlay(
      hand,
      createCard('spades', 'J'),
      0,
      [],
      'hokm',
      'spades',
      'closed'
    );
    expect(res.isLegal).toBe(false);
    expect(res.violationType).toBe('CLOSED_HOKM_LEAD');
    expect(
      evaluateCardPlay([hand[0]], hand[0], 0, [], 'hokm', 'spades', 'closed').isLegal
    ).toBe(true);
  });
});

describe('Ashkal floor-rank rule', () => {
  it('allows Ashkal to the dealer and dealer-left, never on an Ace', () => {
    for (const rank of ['A', '10', '7', 'K'] as const) {
      const state = createMatchState(`ashkal-floor-${rank}`, makePlayers(), {
        enableDeckCut: false,
      });
      startMatch(state, () => 0.42);
      state.round!.floorCard = createCard('spades', rank);
      expect(canBidAshkal(state, 0)).toBe(rank !== 'A');
      expect(canBidAshkal(state, 3)).toBe(rank !== 'A');
      expect(canBidAshkal(state, 1)).toBe(false);
      expect(canBidAshkal(state, 2)).toBe(false);
    }
  });
});

describe('Ashkal during HOKM_ASK (answers to a Hokm call)', () => {
  it('is offered to Ashkal-eligible responders and routes through the BeforeSun window', () => {
    const state = createMatchState('ashkal-hokm-ask', makePlayers(), {
      enableDeckCut: false,
    });
    startMatch(state, () => 0.42);
    expect(placeBid(state, 1, 'pass').ok).toBe(true);
    expect(placeBid(state, 2, 'hokm').ok).toBe(true);
    // Ask queue is [3, 0, 1]; seat 3 is dealer-left (Ashkal-eligible) and an opponent of seat 2.
    expect(getAllowedBidActions(state, 3).actions).toContain('ashkal');
    expect(getAllowedBidActions(state, 3).actions).toContain('double');

    expect(placeBid(state, 3, 'ashkal').ok).toBe(true);
    expect(state.round!.biddingPhase).toBe('qablak');
    expect(state.round!.qablakPending).toMatchObject({
      originalSeat: 3,
      eligibleSeat: 2,
      ashkalUsed: true,
    });
    expect(getAllowedBidActions(state, 2).actions).toEqual(['qablak', 'pass']);

    // Seat 2 declines Qablak -> seat 3 buys Ashkal; floor card goes to seat 3's partner (seat 1).
    expect(placeBid(state, 2, 'pass').ok).toBe(true);
    const floor = state.round!.floorCard!;
    expect(state.phase).toBe('playing');
    expect(state.round!.mode).toBe('sun');
    expect(state.round!.ashkalUsed).toBe(true);
    expect(state.round!.buyerSeat).toBe(3);
    expect(state.round!.hands[1].some((c) => c.id === floor.id)).toBe(true);
    expect(state.round!.hands[3].some((c) => c.id === floor.id)).toBe(false);
  });
});

describe('Qablak window options (all seats)', () => {
  it('resolves Qablak first, then offers the Sun double to both defenders', () => {
    const state = createMatchState('qablak-double', makePlayers(), {
      enableDeckCut: false,
      sunDoubleAt100Only: true,
    });
    startMatch(state, () => 0.42);
    state.scoreUs = 110;
    state.scoreThem = 50;
    expect(placeBid(state, 1, 'pass').ok).toBe(true);
    expect(placeBid(state, 2, 'sun').ok).toBe(true); // buyer team 'us'
    expect(getAllowedBidActions(state, 1).actions).toEqual(['qablak', 'pass']);
    expect(placeBid(state, 1, 'double').ok).toBe(false);
    expect(placeBid(state, 1, 'pass').ok).toBe(true);
    expect(state.round!.biddingPhase).toBe('sun_double');
    expect(placeBid(state, 3, 'pass').ok).toBe(true);
    expect(placeBid(state, 1, 'double').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!.buyerSeat).toBe(2);
    expect(state.round!.doubleLevel).toBe(2);
    expect(state.round!.doublerSeat).toBe(1);
    expect(state.round!.hands[2]).toHaveLength(8);
  });

  it('offers Ashkal to an Ashkal-eligible Qablak seat and opens the next BeforeSun window', () => {
    const state = createMatchState('qablak-ashkal', makePlayers(), {
      enableDeckCut: false,
    });
    startMatch(state, () => 0.42);
    expect(placeBid(state, 1, 'pass').ok).toBe(true);
    expect(placeBid(state, 2, 'pass').ok).toBe(true);
    expect(placeBid(state, 3, 'pass').ok).toBe(true);
    expect(placeBid(state, 0, 'sun').ok).toBe(true);
    // Seat 1 outranks seat 3, so it is asked first; then seat 3 (dealer-left, Ashkal-eligible).
    expect(state.round!.biddingPhase).toBe('qablak');
    expect(state.round!.qablakPending).toMatchObject({ originalSeat: 0, eligibleSeat: 1 });
    expect(placeBid(state, 1, 'pass').ok).toBe(true);
    expect(state.round!.qablakPending).toMatchObject({ originalSeat: 0, eligibleSeat: 3 });
    expect(getAllowedBidActions(state, 3).actions).toContain('ashkal');

    expect(placeBid(state, 3, 'ashkal').ok).toBe(true);
    // A new BeforeSun window now targets the previous speaker before seat 3 (seat 2).
    expect(state.round!.biddingPhase).toBe('qablak');
    expect(state.round!.qablakPending).toMatchObject({
      originalSeat: 3,
      eligibleSeat: 2,
      ashkalUsed: true,
    });
    expect(placeBid(state, 2, 'pass').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!.mode).toBe('sun');
    expect(state.round!.buyerSeat).toBe(3);
    expect(state.round!.ashkalUsed).toBe(true);
    const floor = state.round!.floorCard!;
    // Ashkal floor recipient = buyer's partner (seat 1).
    expect(state.round!.hands[1].some((c) => c.id === floor.id)).toBe(true);
  });
});

describe('Projects & Baloot (المشاريع والبلوت)', () => {
  it('detects 400 in Sun vs 100 in Hokm for four Aces', () => {
    const hand = [
      createCard('spades', 'A'),
      createCard('hearts', 'A'),
      createCard('diamonds', 'A'),
      createCard('clubs', 'A'),
      createCard('spades', '7'),
      createCard('hearts', '8'),
      createCard('diamonds', '9'),
      createCard('clubs', '10'),
    ];
    const sunProjs = detectProjects(hand, 'sun', 0);
    expect(sunProjs).toHaveLength(1);
    expect(sunProjs[0].type).toBe('400');

    const hokmProjs = detectProjects(hand, 'hokm', 0);
    expect(hokmProjs).toHaveLength(1);
    expect(hokmProjs[0].type).toBe('100');
  });

  it('resolves project tie-breaks by top card and then turn order right of dealer', () => {
    const siraHigh = detectProjects(
      [createCard('spades', 'Q'), createCard('spades', 'K'), createCard('spades', 'A')],
      'sun',
      1
    );
    const siraLow = detectProjects(
      [createCard('hearts', '7'), createCard('hearts', '8'), createCard('hearts', '9')],
      'sun',
      0
    );
    const res = resolveDeclaredProjects({ 0: siraLow, 1: siraHigh, 2: [], 3: [] }, 0);
    expect(res.winningTeam).toBe('them');

    // Equal top card: seat 1 (right of dealer 0) beats seat 2
    const siraEqualUs = detectProjects(
      [createCard('hearts', 'Q'), createCard('hearts', 'K'), createCard('hearts', 'A')],
      'sun',
      2
    );
    const resTie = resolveDeclaredProjects({ 0: [], 1: siraHigh, 2: siraEqualUs, 3: [] }, 0);
    expect(resTie.winningTeam).toBe('them');
  });

  it('detects Baloot (K+Q of trump) and keeps Baloot even on Khosara', () => {
    const hand = [createCard('hearts', 'K'), createCard('hearts', 'Q')];
    expect(hasBaloot(hand, 'hokm', 'hearts')).toBe(true);
    expect(hasBaloot(hand, 'sun', null)).toBe(false);

    const summary = computeRoundSummary({
      roundNumber: 1,
      mode: 'hokm',
      trumpSuit: 'hearts',
      buyerSeat: 0,
      buyerTeam: 'us',
      doubleLevel: 1,
      hokmOpenMode: 'open',
      abnatUs: 60,
      abnatThem: 102,
      tricksWonUs: 3,
      tricksWonThem: 5,
      winningProjectsTeam: null,
      winningProjects: [],
      allDeclaredProjects: [],
      balootTeam: 'us',
      scoreUsBefore: 0,
      scoreThemBefore: 0,
      targetScore: 152,
    });
    expect(summary.outcome).toBe('khosara');
    expect(summary.pointsUs).toBe(2); // Baloot preserved
    expect(summary.pointsThem).toBe(16);
  });
});

describe('Abnat Rounding & Special Outcomes (حساب الأبناط والكبوت)', () => {
  it('always sums Hokm points to 16 including the 86/76 tie case', () => {
    for (let a = 0; a <= 162; a++) {
      const { us, them } = hokmAbnatToPoints(a, 162 - a);
      expect(us + them).toBe(16);
    }
    expect(hokmAbnatToPoints(86, 76)).toEqual({ us: 8, them: 8 });
  });

  it('always sums Sun points to 26 for all splits of 130 raw Abnat', () => {
    for (let a = 0; a <= 130; a++) {
      const { us, them } = sunAbnatToPoints(a, 130 - a);
      expect(us + them).toBe(26);
    }
  });
});

describe('Qayd System (نظام القيد — صحيح وباطل)', () => {
  function setupPlayingQaydState(): MatchState {
    const state = createMatchState('test-room', makePlayers(), {
      ruleMode: 'qayd',
      enableDeckCut: false,
      sunDoubleAt100Only: true,
    });
    startMatch(state, () => 0.42);
    // Seat 1 bids Sun immediately
    placeBid(state, 1, 'sun');
    expect(state.phase).toBe('playing');
    // Craft deterministic hands for trick 0
    state.round!.hands = {
      0: [createCard('spades', '7'), createCard('hearts', '8')],
      1: [createCard('spades', 'A'), createCard('hearts', '9')],
      2: [createCard('spades', '10'), createCard('clubs', '7')],
      3: [createCard('diamonds', '7'), createCard('hearts', '7')],
    };
    state.round!.turnSeat = 1;
    state.round!.currentTrickLead = 1;
    return state;
  }

  it('records silent violation in Qayd mode and awards full round on valid Qayd', () => {
    const state = setupPlayingQaydState();
    // Seat 1 leads A-spades
    expect(playCard(state, 1, 'A-spades').ok).toBe(true);
    // Seat 2 HOLDS 10-spades, but illegally plays 7-clubs (NO_FOLLOW_SUIT)
    expect(playCard(state, 2, '7-clubs').ok).toBe(true);
    expect(state.round!.violations).toHaveLength(1);
    expect(state.round!.violations[0].type).toBe('NO_FOLLOW_SUIT');

    // Client view never exposes hidden violations or opponents' hands
    const view1 = createClientView(state, 1);
    expect('violations' in (view1.round as object)).toBe(false);

    // Opponent (seat 1) calls Qayd
    expect(openQayd(state, 1).ok).toBe(true);
    expect(state.phase).toBe('qayd_review');

    const res = submitQaydClaim(state, 1, {
      trickIndex: 0,
      offenderSeat: 2,
      violationType: 'NO_FOLLOW_SUIT',
      proofCardId: '10-spades',
    });
    expect(res.ok).toBe(true);
    expect(res.result?.valid).toBe(true);
    expect(state.phase).toBe('qayd_verdict');
    expect(dismissQaydVerdict(state).ok).toBe(true);
    expect(state.phase).toBe('round_over');
    expect(state.scoreThem).toBe(26); // Full Sun round awarded to accuser
    expect(state.scoreUs).toBe(0);
  });

  it('accepts a Qayd on a trump lead in a closed double, also after trump was played', () => {
    const state = setupPlayingQaydState();
    const round = state.round!;
    Object.assign(round, { mode: 'hokm', trumpSuit: 'spades', hokmOpenMode: 'closed', doubleLevel: 2 });
    round.hands = {
      0: [createCard('hearts', '8'), createCard('clubs', '8')],
      1: [createCard('hearts', 'A'), createCard('clubs', '9')],
      2: [createCard('spades', '7'), createCard('spades', 'J'), createCard('clubs', '7')],
      3: [createCard('hearts', '7'), createCard('clubs', '10')],
    };
    // Seat 2 has no hearts and cuts, then leads trump while still holding a club
    for (const [seat, id] of [[1, 'A-hearts'], [2, '7-spades'], [3, '7-hearts'], [0, '8-hearts']] as const) {
      expect(playCard(state, seat, id).ok).toBe(true);
    }
    expect(playCard(state, 2, 'J-spades').ok).toBe(true);
    expect(openQayd(state, 1).ok).toBe(true);
    const res = submitQaydClaim(state, 1, {
      trickIndex: 1,
      offenderSeat: 2,
      violationType: 'CLOSED_HOKM_LEAD',
      playedCardId: 'J-spades',
    });
    expect(res.result?.valid).toBe(true);
  });

  it('takes any trump as proof that a trump lead was not followed', () => {
    const res = evaluateCardPlay(
      [createCard('spades', 'J'), createCard('spades', '7'), createCard('hearts', '8')],
      createCard('hearts', '8'),
      2,
      [{ seat: 1, card: createCard('spades', 'Q') }],
      'hokm',
      'spades',
      'open'
    );
    expect(res.violationType).toBe('NO_FOLLOW_SUIT');
    expect(res.legalCards.map((c) => c.id)).toEqual(['J-spades']);
    expect(res.requiredCards!.map((c) => c.id)).toEqual(['J-spades', '7-spades']);
  });

  it('penalizes false Qayd accusation and prevents peeking via cancelQayd', () => {
    const state = setupPlayingQaydState();
    expect(playCard(state, 1, 'A-spades').ok).toBe(true);
    expect(playCard(state, 2, '10-spades').ok).toBe(true); // Legal play

    expect(openQayd(state, 1).ok).toBe(true);
    // In qayd_review, all 4 remaining hands are revealed (اكشف الورق)
    const view1 = createClientView(state, 1);
    expect(Object.keys(view1.round!.revealedHands)).toHaveLength(4);

    const res = submitQaydClaim(state, 1, {
      trickIndex: 0,
      offenderSeat: 2,
      violationType: 'NO_FOLLOW_SUIT',
    });
    expect(res.ok).toBe(true);
    expect(res.result?.valid).toBe(false);
    expect(state.phase).toBe('qayd_verdict');
    expect(state.scoreUs).toBe(26); // False accuser punished
    expect(state.scoreThem).toBe(0);

    // Calling cancelQayd in a fresh review also prevents peeking exploit
    const state2 = setupPlayingQaydState();
    expect(playCard(state2, 1, 'A-spades').ok).toBe(true);
    expect(openQayd(state2, 2).ok).toBe(true);
    expect(cancelQayd(state2, 2).ok).toBe(true);
    expect(state2.phase).toBe('qayd_verdict');
    expect(state2.round!.qaydResult?.valid).toBe(false);
  });

  it('supports 2-card Pink+Green Qayd claim and blocks Qayd after round_over', () => {
    const state = setupPlayingQaydState();
    expect(playCard(state, 1, 'A-spades').ok).toBe(true);
    expect(playCard(state, 2, '7-clubs').ok).toBe(true); // Illegal. Seat 2 still holds 10-spades

    expect(openQayd(state, 1).ok).toBe(true);
    const res = submitQaydClaim(state, 1, {
      trickIndex: 0,
      offenderSeat: 2,
      violationType: 'NO_FOLLOW_SUIT',
      playedCardId: '7-clubs',
      proofCardId: '10-spades',
    });
    expect(res.ok).toBe(true);
    expect(res.result?.valid).toBe(true);
    expect(res.result?.offendingCardId).toBe('7-clubs');
    expect(res.result?.proofCardId).toBe('10-spades');
    expect(state.phase).toBe('qayd_verdict');
    expect(dismissQaydVerdict(state).ok).toBe(true);
    expect(state.phase).toBe('round_over');

    // Once round_over (النشرة) is reached, Qayd can no longer be opened
    expect(openQayd(state, 0).ok).toBe(false);
  });

  it('enforces 4-of-a-kind 100 beating 5-card sequence 100, blind project counts, Trick-2 placement, single Baloot call, Wrong Ekka, and Free-mode Sawa challenge', () => {
    // 1. 4 Tens (100 4-of-a-kind) must beat 10-J-Q-K-A (100 5-card sequence)
    const fourTens = detectProjects(
      [createCard('spades', '10'), createCard('hearts', '10'), createCard('diamonds', '10'), createCard('clubs', '10')],
      'sun',
      2
    )[0];
    const topSeq100 = detectProjects(
      [createCard('spades', '10'), createCard('spades', 'J'), createCard('spades', 'Q'), createCard('spades', 'K'), createCard('spades', 'A')],
      'sun',
      1
    )[0];
    expect(compareProjects(fourTens, topSeq100, 0)).toBeGreaterThan(0);

    // 2. Blind count declaration: 400 is ignored in Hokm; declaring 100 with 4 Aces in Hokm succeeds; fake projects return []
    const fourAcesHand = [
      createCard('spades', 'A'),
      createCard('hearts', 'A'),
      createCard('diamonds', 'A'),
      createCard('clubs', 'A'),
      createCard('spades', '7'),
      createCard('hearts', '8'),
      createCard('diamonds', '9'),
      createCard('clubs', '10'),
    ];
    expect(matchDeclaredCountsToHand(fourAcesHand, 'hokm', 0, { '400': 1 })).toHaveLength(0);
    expect(matchDeclaredCountsToHand(fourAcesHand, 'hokm', 0, { '100': 1 })).toHaveLength(1);
    expect(matchDeclaredCountsToHand(fourAcesHand, 'sun', 0, { '400': 1 })).toHaveLength(1);
    expect(matchDeclaredCountsToHand(fourAcesHand, 'sun', 0, { '50': 1 })).toHaveLength(0);

    // 3. Baloot called once only when both K and Q of trump are placed
    const hState = createMatchState('baloot-once', makePlayers(), {
      ruleMode: 'qayd',
      enableDeckCut: false,
    });
    startMatch(hState, () => 0.42);
    hState.round!.floorCard = createCard('spades', '7');
    expect(placeBid(hState, 1, 'hokm').ok).toBe(true);
    expect(placeBid(hState, 2, 'pass').ok).toBe(true);
    expect(placeBid(hState, 3, 'pass').ok).toBe(true);
    expect(placeBid(hState, 0, 'pass').ok).toBe(true);
    // R1 Hokm buyer confirmation (`تأكيد حكم` | `يقلب صن`) — opponents already passed Double in HOKM_ASK
    expect(hState.phase).toBe('bidding_hokm_confirm');
    expect(hState.round!.biddingPhase).toBe('hokm_confirm');
    expect(hState.round!.hands[0]).toHaveLength(5);
    expect(placeBid(hState, 1, 'confirm_hokm').ok).toBe(true);
    expect(hState.phase).toBe('playing');
    expect(hState.round!.hands[0]).toHaveLength(8);

    hState.round!.hands = {
      0: [createCard('spades', 'K'), createCard('spades', 'Q'), createCard('hearts', '7')],
      1: [createCard('spades', '7'), createCard('spades', '8'), createCard('hearts', '8')],
      2: [createCard('spades', '9'), createCard('spades', '10'), createCard('hearts', '9')],
      3: [createCard('spades', 'J'), createCard('spades', 'A'), createCard('hearts', '10')],
    };
    hState.round!.balootHolderSeat = 0;
    hState.round!.balootDeclaredCount = 0;
    hState.round!.turnSeat = 0;
    hState.round!.currentTrickLead = 0;

    // Play 1st Baloot card (K-spades) -> no callout yet
    const beforeCallouts = hState.callouts.filter((c) => c.kind === 'baloot').length;
    expect(playCard(hState, 0, 'K-spades').ok).toBe(true);
    expect(hState.callouts.filter((c) => c.kind === 'baloot').length).toBe(beforeCallouts);

    expect(playCard(hState, 1, '7-spades').ok).toBe(true);
    expect(playCard(hState, 2, '9-spades').ok).toBe(true);
    expect(playCard(hState, 3, 'J-spades').ok).toBe(true);

    // Seat 3 leads next trick; Seat 0 plays 2nd Baloot card (Q-spades) -> calls "بلوت!" once
    expect(playCard(hState, 3, 'A-spades').ok).toBe(true);
    expect(playCard(hState, 0, 'Q-spades').ok).toBe(true);
    expect(hState.callouts.filter((c) => c.kind === 'baloot')).toHaveLength(beforeCallouts + 1);

    // 4. Wrong Ekka in Free Hokm: leading 10-clubs while A-clubs is unplayed -> caught by submitWrongEkkaQayd
    const ekkaState = createMatchState('ekka-test', makePlayers(), {
      ruleMode: 'qayd',
      enableDeckCut: false,
    });
    startMatch(ekkaState, () => 0.42);
    ekkaState.round!.floorCard = createCard('spades', '7');
    placeBid(ekkaState, 1, 'hokm');
    placeBid(ekkaState, 2, 'pass');
    placeBid(ekkaState, 3, 'pass');
    placeBid(ekkaState, 0, 'pass');
    placeBid(ekkaState, 1, 'confirm_hokm');
    expect(ekkaState.phase).toBe('playing');
    ekkaState.round!.hands = {
      0: [createCard('clubs', '10'), createCard('hearts', '7')],
      1: [createCard('clubs', 'A'), createCard('hearts', '8')],
      2: [createCard('clubs', '7'), createCard('hearts', '9')],
      3: [createCard('clubs', '8'), createCard('hearts', '10')],
    };
    ekkaState.round!.turnSeat = 0;
    ekkaState.round!.currentTrickLead = 0;
    expect(playCard(ekkaState, 0, '10-clubs', { declareEkka: true }).ok).toBe(true);
    const ekkaRes = submitWrongEkkaQayd(ekkaState, 1);
    expect(ekkaRes.ok).toBe(true);
    expect(ekkaRes.result?.valid).toBe(true);
    expect(ekkaRes.result?.offendingCardId).toBe('10-clubs');
    expect(ekkaState.phase).toBe('qayd_verdict');

    // 5. Free-mode Sawa challenge (`سوا خطأ`): seat 0 calls Sawa without guaranteed win -> seat 1 catches
    const sawaState = setupPlayingQaydState();
    sawaState.round!.turnSeat = 0;
    sawaState.round!.currentTrickLead = 0;
    sawaState.round!.currentTrickIndex = 6;
    // Seat 0 holds 7-spades, 8-hearts -> not guaranteed
    const sawaCall = claimSawa(sawaState, 0);
    expect(sawaCall.ok).toBe(true);
    expect(sawaCall.pending).toBe(true);
    expect(sawaState.phase).toBe('sawa_pending');
    const chal = challengePendingSawa(sawaState, 1);
    expect(chal.ok).toBe(true);
    expect(chal.result?.valid).toBe(true);
    expect(sawaState.phase).toBe('qayd_verdict');
    expect(sawaState.scoreThem).toBe(26);
  });

  it('allows Sawa with any number of cards in Free mode and 4 at most in Limited mode', () => {
    const state = setupPlayingQaydState();
    state.round!.turnSeat = 0;
    state.round!.currentTrickLead = 0;
    state.round!.hands[0] = [
      createCard('spades', 'A'),
      createCard('spades', '10'),
      createCard('spades', 'K'),
      createCard('hearts', 'A'),
      createCard('hearts', '10'),
    ];
    // No mathematical hint in free mode
    expect(createClientView(state, 0).round!.canClaimSawaNow).toBe(true);
    expect(claimSawa(state, 0)).toEqual({ ok: true, pending: true });

    // Guided mode: Sawa with <=4 cards only when guaranteed; bot respects <=4
    const gState = createMatchState('guided-sawa', makePlayers(), {
      ruleMode: 'guided',
      enableDeckCut: false,
    });
    startMatch(gState, () => 0.42);
    placeBid(gState, 1, 'sun');
    gState.round!.turnSeat = 0;
    gState.round!.currentTrickLead = 0;
    gState.round!.currentTrickIndex = 3; // 5 cards remaining = Trick 4
    // 5 unbeatable cards -> bot must not claim Sawa with 5 cards
    gState.round!.hands = {
      0: [createCard('spades', 'A'), createCard('spades', '10'), createCard('spades', 'K'), createCard('hearts', 'A'), createCard('hearts', '10')],
      1: [createCard('spades', '7'), createCard('hearts', '7'), createCard('diamonds', '7'), createCard('clubs', '7'), createCard('clubs', '8')],
      2: [createCard('spades', '8'), createCard('hearts', '8'), createCard('diamonds', '8'), createCard('clubs', '9'), createCard('clubs', 'J')],
      3: [createCard('spades', '9'), createCard('hearts', '9'), createCard('diamonds', '9'), createCard('clubs', 'Q'), createCard('clubs', 'K')],
    };
    expect(chooseBotAction(gState, 0).kind).toBe('play');
    expect(createClientView(gState, 0).round!.canClaimSawaNow).toBe(false);
    expect(claimSawa(gState, 0)).toEqual({ ok: false, error: SAWA_MAX_CARDS_ERROR_AR });

    // 4 non-guaranteed cards in guided mode -> rejected
    gState.round!.hands[0] = [createCard('spades', '7'), createCard('hearts', '7'), createCard('diamonds', '7'), createCard('clubs', '7')];
    gState.round!.hands[1] = [createCard('spades', 'A'), createCard('hearts', 'A'), createCard('diamonds', 'A'), createCard('clubs', 'A')];
    expect(claimSawa(gState, 0).ok).toBe(false);

    // 4 guaranteed master cards in guided mode -> accepted and bot claims Sawa
    gState.round!.hands[0] = [createCard('spades', 'A'), createCard('spades', '10'), createCard('hearts', 'A'), createCard('hearts', '10')];
    gState.round!.hands[1] = [createCard('spades', '7'), createCard('spades', '8'), createCard('hearts', '7'), createCard('hearts', '8')];
    gState.round!.hands[2] = [createCard('diamonds', '7'), createCard('diamonds', '8'), createCard('clubs', '7'), createCard('clubs', '8')];
    gState.round!.hands[3] = [createCard('spades', '9'), createCard('hearts', '9'), createCard('diamonds', '9'), createCard('clubs', '9')];
    expect(chooseBotAction(gState, 0)).toEqual({ kind: 'sawa' });
    expect(claimSawa(gState, 0).ok).toBe(true);
  });

  it('resolves Trick-1 projects at Trick-1 end, reveals only winning team on Trick 2, and blocks declaration after first play', () => {
    const state = createMatchState('proj-lifecycle', makePlayers(), {
      ruleMode: 'qayd',
      enableDeckCut: false,
    });
    startMatch(state, () => 0.42);
    placeBid(state, 1, 'sun');
    // Seat 0 holds 50 (7-8-9-10 spades); Seat 1 holds Sira (7-8-9 hearts)
    state.round!.hands = {
      0: [createCard('spades', '7'), createCard('spades', '8'), createCard('spades', '9'), createCard('spades', '10'), createCard('clubs', '7'), createCard('clubs', '8'), createCard('diamonds', '7'), createCard('diamonds', '8')],
      1: [createCard('hearts', '7'), createCard('hearts', '8'), createCard('hearts', '9'), createCard('spades', 'A'), createCard('clubs', '9'), createCard('clubs', '10'), createCard('diamonds', '9'), createCard('diamonds', '10')],
      2: [createCard('spades', 'J'), createCard('spades', 'Q'), createCard('hearts', '10'), createCard('hearts', 'J'), createCard('clubs', 'J'), createCard('clubs', 'Q'), createCard('diamonds', 'J'), createCard('diamonds', 'Q')],
      3: [createCard('spades', 'K'), createCard('hearts', 'Q'), createCard('hearts', 'K'), createCard('hearts', 'A'), createCard('clubs', 'K'), createCard('clubs', 'A'), createCard('diamonds', 'K'), createCard('diamonds', 'A')],
    };
    for (const s of [0, 1, 2, 3] as Seat[]) {
      state.round!.initialHands[s] = [...state.round!.hands[s]];
      state.round!.availableProjects[s] = detectProjects(state.round!.hands[s], 'sun', s);
    }
    state.round!.turnSeat = 1;
    state.round!.currentTrickLead = 1;

    // Both seats declare in Trick 1 before playing their card
    expect(declareProjects(state, 1, { sira: 1 }).ok).toBe(true);
    expect(declareProjects(state, 0, { '50': 1 }).ok).toBe(true);

    // Play Trick 1: Seat 1 -> 2 -> 3 -> 0
    expect(playCard(state, 1, 'A-spades').ok).toBe(true);
    // Seat 1 cannot declare again after playing their 1st card
    expect(declareProjects(state, 1, { sira: 1 }).ok).toBe(false);
    expect(playCard(state, 2, 'J-spades').ok).toBe(true);
    expect(playCard(state, 3, 'K-spades').ok).toBe(true);
    // Nothing revealed during Trick 1
    expect(createClientView(state, 1).round!.placedProjectsBySeat).toEqual({});
    expect(playCard(state, 0, '7-spades').ok).toBe(true);

    // End of Trick 1: resolved -> 'us' (seat 0's 50) beats 'them' (seat 1's Sira); still not placed until Trick 2
    expect(state.round!.projectsResolved).toBe(true);
    expect(state.round!.winningProjectsTeam).toBe('us');
    expect(state.round!.placedProjectSeats).toEqual([]);

    // Trick 2: Seat 1 (losing team) plays -> never reveals
    expect(playCard(state, 1, '7-hearts').ok).toBe(true);
    expect(createClientView(state, 0).round!.placedProjectsBySeat[1]).toBeUndefined();
    expect(playCard(state, 2, '10-hearts').ok).toBe(true);
    expect(playCard(state, 3, 'A-hearts').ok).toBe(true);
    // Seat 0 (winning team holder) plays Trick 2 -> reveals their 50 project
    expect(playCard(state, 0, '7-clubs').ok).toBe(true);
    expect(state.round!.placedProjectSeats).toEqual([0]);
    expect(createClientView(state, 1).round!.placedProjectsBySeat[0]).toHaveLength(1);
    expect(createClientView(state, 1).round!.placedProjectsBySeat[1]).toBeUndefined();
  });

  it('allows Sun override after Hokm2 in Round 2 and preserves remaining Sira after 4-of-a-kind', () => {
    // 4 Kings + Q-J-10 of Spades -> 100 (4K) + Sira (10-J-Q spades)
    const comboHand = [
      createCard('spades', 'K'),
      createCard('hearts', 'K'),
      createCard('diamonds', 'K'),
      createCard('clubs', 'K'),
      createCard('spades', 'Q'),
      createCard('spades', 'J'),
      createCard('spades', '10'),
      createCard('diamonds', '7'),
    ];
    const projs = detectProjects(comboHand, 'sun', 0);
    expect(projs.map((p) => p.type).sort()).toEqual(['100', 'sira']);

    // Kaboot cancels losing team's projects
    const kabootSum = computeRoundSummary({
      roundNumber: 1,
      mode: 'hokm',
      trumpSuit: 'spades',
      buyerSeat: 0,
      buyerTeam: 'us',
      doubleLevel: 1,
      hokmOpenMode: 'open',
      abnatUs: 162,
      abnatThem: 0,
      tricksWonUs: 8,
      tricksWonThem: 0,
      winningProjectsTeam: 'them',
      winningProjects: [
        { id: 'p1', type: '100', seat: 1, cards: [], abnat: 100, isFourOfAKind: true, topRankOrder: 6 },
      ],
      allDeclaredProjects: [],
      balootTeam: null,
      scoreUsBefore: 0,
      scoreThemBefore: 0,
      targetScore: 152,
    });
    expect(kabootSum.outcome).toBe('kaboot');
    expect(kabootSum.pointsUs).toBe(25);
    expect(kabootSum.pointsThem).toBe(0);

    // Round 2: seat 1 bids unnamed hokm2 (no suit stored yet), seat 2 overrides with Sun -> Qablak offered to seat 1
    const st = createMatchState('r2-test', makePlayers(), { enableDeckCut: false });
    startMatch(st, () => 0.25);
    expect(placeBid(st, 1, 'pass').ok).toBe(true);
    expect(placeBid(st, 2, 'pass').ok).toBe(true);
    expect(placeBid(st, 3, 'pass').ok).toBe(true);
    expect(placeBid(st, 0, 'pass').ok).toBe(true);
    expect(st.phase).toBe('bidding_r2');
    expect(st.round!.biddingPhase).toBe('r2_fresh');

    expect(placeBid(st, 1, 'hokm2').ok).toBe(true);
    expect(st.phase).toBe('bidding_r2');
    expect(st.round!.biddingPhase).toBe('hokm_ask');
    expect(st.round!.hokmBidderSeat).toBe(1);
    expect(st.round!.tentativeHokmSuit).toBeNull(); // suit not stored at bid time
    expect(st.round!.trumpSuit).toBeNull();
    expect(placeBid(st, 2, 'sun').ok).toBe(true);
    // Qablak window offered to previous speaker (seat 1)
    expect(st.round!.biddingPhase).toBe('qablak');
    expect(st.round!.turnSeat).toBe(1);
    expect(placeBid(st, 1, 'pass').ok).toBe(true);
    expect(st.round!.mode).toBe('sun');
    expect(st.round!.buyerSeat).toBe(2);
  });

  it('Acceptance #1-#7 & #12: complete bidding, Qablak, Hokm2 deferred naming, doubling ladder, Sun double, and doubled-tie scoring', () => {
    // --- R1 order (dealer right -> dealer last), 4 passes -> R2, 4 R2 wala -> redeal next dealer & no score change ---
    const s1 = createMatchState('acc-1', makePlayers(), { enableDeckCut: false });
    startMatch(s1, () => 0.42);
    s1.scoreUs = 42;
    s1.scoreThem = 31;
    expect(s1.round!.dealerSeat).toBe(0);
    expect(s1.round!.turnSeat).toBe(1); // dealer's right first
    expect(placeBid(s1, 1, 'pass').ok).toBe(true);
    expect(s1.round!.turnSeat).toBe(2);
    expect(placeBid(s1, 2, 'pass').ok).toBe(true);
    expect(s1.round!.turnSeat).toBe(3);
    expect(placeBid(s1, 3, 'pass').ok).toBe(true);
    expect(s1.round!.turnSeat).toBe(0); // dealer speaks last
    expect(placeBid(s1, 0, 'pass').ok).toBe(true);
    expect(s1.phase).toBe('bidding_r2');
    expect(s1.round!.biddingPhase).toBe('r2_fresh');
    expect(s1.round!.turnSeat).toBe(1); // R2 restarts from dealer's right
    expect(placeBid(s1, 1, 'wala').ok).toBe(true);
    expect(placeBid(s1, 2, 'wala').ok).toBe(true);
    expect(placeBid(s1, 3, 'wala').ok).toBe(true);
    expect(placeBid(s1, 0, 'wala').ok).toBe(true);
    // Redeal with next dealer (seat 1), scores unchanged
    expect(s1.phase).toBe('bidding_r1');
    expect(s1.round!.dealerSeat).toBe(1);
    expect(s1.round!.turnSeat).toBe(2);
    expect(s1.scoreUs).toBe(42);
    expect(s1.scoreThem).toBe(31);

    // --- R1 Hokm is not final; earlier passers ARE asked again wrapping around; Sun -> Qablak; Double -> settled + ladder (no confirm) ---
    const s2a = createMatchState('acc-2a', makePlayers(), { enableDeckCut: false });
    startMatch(s2a, () => 0.42);
    expect(placeBid(s2a, 1, 'pass').ok).toBe(true); // seat 1 passes earlier
    expect(placeBid(s2a, 2, 'hokm').ok).toBe(true); // seat 2 bids Hokm
    expect(s2a.round!.biddingPhase).toBe('hokm_ask');
    expect(s2a.round!.hokmAskQueue).toEqual([3, 0, 1]); // asks 3, then 0 (partner), then 1 (earlier passer)
    expect(placeBid(s2a, 3, 'pass').ok).toBe(true);
    // Seat 0 is Hokm bidder's partner -> cannot double
    expect(getAllowedBidActions(s2a, 0).actions).not.toContain('double');
    expect(placeBid(s2a, 0, 'double').ok).toBe(false);
    expect(placeBid(s2a, 0, 'pass').ok).toBe(true);
    // Earlier passer seat 1 IS asked again and overrides with Sun. It has top priority -> no Qablak.
    expect(s2a.round!.turnSeat).toBe(1);
    expect(placeBid(s2a, 1, 'sun').ok).toBe(true);
    expect(s2a.phase).toBe('playing');
    expect(s2a.round!.mode).toBe('sun');
    expect(s2a.round!.buyerSeat).toBe(1);

    // Opponent doubles during HOKM_ASK -> Hokm settles immediately, ladder starts, no confirm turn
    const s2b = createMatchState('acc-2b', makePlayers(), { enableDeckCut: false });
    startMatch(s2b, () => 0.42);
    s2b.round!.floorCard = createCard('hearts', 'K');
    expect(placeBid(s2b, 1, 'hokm').ok).toBe(true);
    expect(placeBid(s2b, 2, 'double').ok).toBe(true); // opponent doubles during HOKM_ASK
    expect(s2b.phase).toBe('doubling');
    expect(s2b.round!.biddingPhase).toBe('double_open_choice');
    expect(s2b.round!.buyerSeat).toBe(1);
    expect(s2b.round!.doublerSeat).toBe(2);
    expect(s2b.round!.turnSeat).toBe(2); // Doubler chooses open/closed
    expect(s2b.round!.hands[1]).toHaveLength(5);

    // --- All 3 pass after Hokm -> Hokm bidder gets confirm_hokm/to_sun even if DEALER ---
    const s3a = createMatchState('acc-3-dealer-confirm', makePlayers(), { enableDeckCut: false });
    startMatch(s3a, () => 0.42);
    s3a.round!.floorCard = createCard('clubs', 'Q');
    expect(placeBid(s3a, 1, 'pass').ok).toBe(true);
    expect(placeBid(s3a, 2, 'pass').ok).toBe(true);
    expect(placeBid(s3a, 3, 'pass').ok).toBe(true);
    expect(placeBid(s3a, 0, 'hokm').ok).toBe(true); // Dealer (seat 0) buys Hokm
    expect(placeBid(s3a, 1, 'pass').ok).toBe(true);
    expect(placeBid(s3a, 2, 'pass').ok).toBe(true);
    expect(placeBid(s3a, 3, 'pass').ok).toBe(true);
    // Required even when Hokm bidder is the dealer
    expect(s3a.phase).toBe('bidding_hokm_confirm');
    expect(s3a.round!.biddingPhase).toBe('hokm_confirm');
    expect(s3a.round!.turnSeat).toBe(0);
    expect(getAllowedBidActions(s3a, 0).actions).toEqual(['confirm_hokm', 'to_sun']);
    // Hokm2 not allowed in R1 confirm
    expect(placeBid(s3a, 0, 'hokm2', 'spades').ok).toBe(false);
    expect(placeBid(s3a, 0, 'confirm_hokm').ok).toBe(true);
    expect(s3a.phase).toBe('playing');
    expect(s3a.round!.mode).toBe('hokm');
    expect(s3a.round!.trumpSuit).toBe('clubs'); // floor suit
    expect(s3a.round!.buyerSeat).toBe(0);

    // Non-dealer Hokm -> all 3 pass -> confirm turn -> to_sun -> Sun buyer
    const s3b = createMatchState('acc-3-tosun', makePlayers(), { enableDeckCut: false });
    startMatch(s3b, () => 0.42);
    s3b.round!.floorCard = createCard('hearts', '9');
    expect(placeBid(s3b, 1, 'hokm').ok).toBe(true);
    expect(placeBid(s3b, 2, 'pass').ok).toBe(true);
    expect(placeBid(s3b, 3, 'pass').ok).toBe(true);
    expect(placeBid(s3b, 0, 'pass').ok).toBe(true);
    expect(s3b.phase).toBe('bidding_hokm_confirm');
    expect(placeBid(s3b, 3, 'to_sun').ok).toBe(false); // partner rejected
    expect(placeBid(s3b, 1, 'to_sun').ok).toBe(true);
    expect(s3b.round!.mode).toBe('sun');
    expect(s3b.round!.buyerSeat).toBe(1);
    expect(s3b.phase).toBe('playing');

    // --- Qablak (earlier opponents by bid order, same shape: Sun->Sun & Ashkal->Ashkal with floor to thief's partner) ---
    const s4sun = createMatchState('acc-4-sun', makePlayers(), { enableDeckCut: false });
    startMatch(s4sun, () => 0.42);
    const floor4s = s4sun.round!.floorCard!;
    expect(placeBid(s4sun, 1, 'pass').ok).toBe(true);
    expect(placeBid(s4sun, 2, 'sun').ok).toBe(true);
    expect(s4sun.round!.biddingPhase).toBe('qablak');
    expect(s4sun.round!.turnSeat).toBe(1); // previous speaker (opponent) only
    expect(placeBid(s4sun, 0, 'qablak').ok).toBe(false); // partner of caller cannot Qablak
    expect(placeBid(s4sun, 3, 'qablak').ok).toBe(false); // seat after caller cannot Qablak
    expect(placeBid(s4sun, 1, 'double').ok).toBe(false); // no other action in Qablak window
    expect(placeBid(s4sun, 1, 'qablak').ok).toBe(true);
    // Seat 1 has top priority, so nobody can take it back.
    expect(s4sun.phase).toBe('playing');
    expect(s4sun.round!.mode).toBe('sun');
    expect(s4sun.round!.buyerSeat).toBe(1);
    expect(s4sun.round!.ashkalUsed).toBe(false);
    expect(s4sun.round!.hands[1].some((c) => c.id === floor4s.id)).toBe(true);

    // Ashkal stolen by Qablak -> becomes a plain Sun, the thief keeps the floor card
    const s4ash = createMatchState('acc-4-ashkal', makePlayers(), { enableDeckCut: false });
    startMatch(s4ash, () => 0.42);
    const floor4a = s4ash.round!.floorCard!;
    expect(placeBid(s4ash, 1, 'pass').ok).toBe(true);
    expect(placeBid(s4ash, 2, 'pass').ok).toBe(true);
    // Seat 3 = prevSeat(dealer 0) calls Ashkal
    expect(placeBid(s4ash, 3, 'ashkal').ok).toBe(true);
    expect(s4ash.round!.biddingPhase).toBe('qablak');
    expect(s4ash.round!.turnSeat).toBe(2); // seat 2 spoke immediately before seat 3
    expect(placeBid(s4ash, 2, 'qablak').ok).toBe(true); // seat 2 steals Ashkal
    expect(s4ash.round!.turnSeat).toBe(1); // seat 1 outranks seat 2, so it is still asked
    declineQablak(s4ash);
    expect(s4ash.phase).toBe('playing');
    expect(s4ash.round!.mode).toBe('sun');
    expect(s4ash.round!.buyerSeat).toBe(2);
    expect(s4ash.round!.ashkalUsed).toBe(false);
    expect(s4ash.round!.hands[2].some((c) => c.id === floor4a.id)).toBe(true);
    expect(s4ash.round!.hands[0].some((c) => c.id === floor4a.id)).toBe(false);

    // --- Hokm2 unnamed at bid time; opponents double without knowing suit; deferred 3-suit naming (floor suit rejected) ---
    const s5 = createMatchState('acc-5-hokm2', makePlayers(), { enableDeckCut: false });
    startMatch(s5, () => 0.42);
    s5.round!.floorCard = createCard('hearts', '10');
    expect(placeBid(s5, 1, 'pass').ok).toBe(true);
    expect(placeBid(s5, 2, 'pass').ok).toBe(true);
    expect(placeBid(s5, 3, 'pass').ok).toBe(true);
    expect(placeBid(s5, 0, 'pass').ok).toBe(true);
    expect(placeBid(s5, 1, 'hokm2').ok).toBe(true);
    // No suit stored at bid time
    expect(s5.round!.tentativeHokmSuit).toBeNull();
    expect(s5.round!.trumpSuit).toBeNull();
    // Opponent (seat 2) doubles without seeing the suit
    expect(placeBid(s5, 2, 'double').ok).toBe(true);
    expect(s5.round!.biddingPhase).toBe('double_open_choice');
    expect(s5.round!.trumpSuit).toBeNull();
    expect(placeBid(s5, 2, 'hokm_close').ok).toBe(true);
    // R2 Hokm2 buyer after Double sees 3 suits + Triple; there is no Pass button.
    expect(s5.round!.biddingPhase).toBe('triple');
    expect(getAllowedBidActions(s5, 1).actions).toEqual(['name_suit', 'triple']);
    expect(getAllowedBidActions(s5, 1).suits).toEqual(['spades', 'clubs', 'diamonds']);
    expect(placeBid(s5, 1, 'pass').ok).toBe(false);
    // Naming the suit settles Hokm at the current x2/closed level and ends the ladder.
    expect(placeBid(s5, 1, 'name_suit', 'hearts').ok).toBe(false);
    expect(placeBid(s5, 1, 'name_suit', 'bogus' as Suit).ok).toBe(false);
    expect(placeBid(s5, 1, 'name_suit', 'diamonds').ok).toBe(true);
    expect(s5.phase).toBe('playing');
    expect(s5.round!.trumpSuit).toBe('diamonds');
    expect(s5.round!.doubleLevel).toBe(2);
    expect(s5.round!.hokmOpenMode).toBe('closed');
    expect(s5.round!.hands[1]).toHaveLength(8);

    // Doubled Hokm2 where the ladder ends at Four decline -> suits-only naming, no ToSun.
    const s5final = createMatchState('acc-5-hokm2-final', makePlayers(), { enableDeckCut: false });
    startMatch(s5final, () => 0.42);
    s5final.round!.floorCard = createCard('hearts', '10');
    for (const s of [1, 2, 3, 0] as Seat[]) placeBid(s5final, s, 'pass');
    expect(placeBid(s5final, 1, 'hokm2').ok).toBe(true);
    expect(placeBid(s5final, 2, 'double').ok).toBe(true);
    expect(placeBid(s5final, 2, 'hokm_close').ok).toBe(true);
    expect(placeBid(s5final, 1, 'triple').ok).toBe(true);
    expect(placeBid(s5final, 2, 'pass').ok).toBe(true);
    expect(s5final.round!.biddingPhase).toBe('hokm2_suit');
    expect(s5final.round!.turnSeat).toBe(1);
    expect(getAllowedBidActions(s5final, 1).actions).toEqual(['name_suit']);
    expect(getAllowedBidActions(s5final, 1).suits).toEqual(['spades', 'clubs', 'diamonds']);
    expect(placeBid(s5final, 1, 'to_sun').ok).toBe(false);
    expect(placeBid(s5final, 1, 'name_suit', 'diamonds').ok).toBe(true);
    expect(s5final.phase).toBe('playing');
    expect(s5final.round!.doubleLevel).toBe(3);
    expect(s5final.round!.hokmOpenMode).toBe('open');

    // Undoubled Hokm2 allows To Sun in hokm2_suit
    const s5b = createMatchState('acc-5-hokm2-tosun', makePlayers(), { enableDeckCut: false });
    startMatch(s5b, () => 0.42);
    for (const s of [1, 2, 3, 0] as Seat[]) placeBid(s5b, s, 'pass');
    expect(placeBid(s5b, 1, 'hokm2').ok).toBe(true);
    expect(placeBid(s5b, 2, 'pass').ok).toBe(true);
    expect(placeBid(s5b, 3, 'pass').ok).toBe(true);
    expect(placeBid(s5b, 0, 'pass').ok).toBe(true);
    expect(s5b.round!.biddingPhase).toBe('hokm2_suit');
    expect(getAllowedBidActions(s5b, 1).actions).toContain('to_sun');
    expect(placeBid(s5b, 1, 'to_sun').ok).toBe(true);
    expect(s5b.phase).toBe('playing');
    expect(s5b.round!.mode).toBe('sun');

    // --- Exact Doubling Ladder (doubler open/closed, buyer forced-open Triple, doubler Four + open/closed, buyer forced-open Qahwa, partner never asked) ---
    const s6 = createMatchState('acc-6-ladder', makePlayers(), { enableDeckCut: false });
    startMatch(s6, () => 0.42);
    s6.round!.floorCard = createCard('spades', 'J');
    expect(placeBid(s6, 1, 'hokm').ok).toBe(true);
    expect(placeBid(s6, 2, 'pass').ok).toBe(true);
    expect(placeBid(s6, 3, 'pass').ok).toBe(true); // partner of buyer
    expect(placeBid(s6, 0, 'double').ok).toBe(true); // seat 0 doubles
    expect(s6.round!.biddingPhase).toBe('double_open_choice');
    expect(s6.round!.doublerSeat).toBe(0);
    // Buyer (seat 1) cannot choose open/closed after Double — only doubler (seat 0)
    expect(placeBid(s6, 1, 'hokm_open').ok).toBe(false);
    expect(placeBid(s6, 0, 'hokm_close').ok).toBe(true);
    expect(s6.round!.hokmOpenMode).toBe('closed');
    expect(s6.round!.biddingPhase).toBe('triple');
    expect(s6.round!.turnSeat).toBe(1);
    // Partner (seat 3) cannot triple
    expect(placeBid(s6, 3, 'triple').ok).toBe(false);
    // Buyer calls Triple -> forced open (no open/closed choice)
    expect(placeBid(s6, 1, 'triple').ok).toBe(true);
    expect(s6.round!.doubleLevel).toBe(3);
    expect(s6.round!.hokmOpenMode).toBe('open');
    expect(s6.round!.biddingPhase).toBe('four');
    expect(s6.round!.turnSeat).toBe(0); // original doubler (seat 0)
    expect(placeBid(s6, 2, 'four').ok).toBe(false); // doubler's partner rejected
    // Doubler calls Four -> enters four_open_choice so doubler chooses open/closed again
    expect(placeBid(s6, 0, 'four').ok).toBe(true);
    expect(s6.round!.doubleLevel).toBe(4);
    expect(s6.round!.biddingPhase).toBe('four_open_choice');
    expect(s6.round!.turnSeat).toBe(0);
    expect(placeBid(s6, 0, 'hokm_close').ok).toBe(true); // latest choice stands
    expect(s6.round!.hokmOpenMode).toBe('closed');
    expect(s6.round!.biddingPhase).toBe('qahwa');
    expect(s6.round!.turnSeat).toBe(1);
    expect(placeBid(s6, 3, 'qahwa').ok).toBe(false); // buyer's partner rejected
    // Buyer calls Qahwa -> forced open + deals 5->8 cards
    expect(placeBid(s6, 1, 'qahwa').ok).toBe(true);
    expect(s6.round!.doubleLevel).toBe('gahwa');
    expect(s6.round!.hokmOpenMode).toBe('open');
    expect(s6.phase).toBe('playing');
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      expect(s6.round!.hands[seat]).toHaveLength(8);
    }

    // Decline at Four keeps ×3 open; decline at Qahwa keeps ×4 with Four's closed choice
    const s6dec = createMatchState('acc-6-decline', makePlayers(), { enableDeckCut: false });
    startMatch(s6dec, () => 0.42);
    placeBid(s6dec, 1, 'hokm');
    placeBid(s6dec, 2, 'double');
    placeBid(s6dec, 2, 'hokm_close');
    placeBid(s6dec, 1, 'triple');
    placeBid(s6dec, 2, 'four');
    placeBid(s6dec, 2, 'hokm_close');
    placeBid(s6dec, 1, 'pass'); // decline Qahwa
    expect(s6dec.phase).toBe('playing');
    expect(s6dec.round!.doubleLevel).toBe(4);
    expect(s6dec.round!.hokmOpenMode).toBe('closed');

    // --- Sun doubling only when buyer >= 100 and defender < 100; single ×2; no triple/four/qahwa ---
    const s7no = createMatchState('sun-double-blocked', makePlayers(), { enableDeckCut: false, sunDoubleAt100Only: true });
    startMatch(s7no, () => 0.42);
    s7no.scoreUs = 110;
    s7no.scoreThem = 105; // both >= 100 -> no Sun double
    expect(placeBid(s7no, 1, 'sun').ok).toBe(true);
    expect(s7no.phase).toBe('playing');

    const s7ok = createMatchState('sun-double-ok', makePlayers(), { enableDeckCut: false, sunDoubleAt100Only: true });
    startMatch(s7ok, () => 0.42);
    s7ok.scoreThem = 112;
    s7ok.scoreUs = 64; // buyer 'them' >= 100, defender 'us' < 100 -> allowed
    expect(placeBid(s7ok, 1, 'sun').ok).toBe(true);
    expect(s7ok.phase).toBe('doubling');
    expect(s7ok.round!.biddingPhase).toBe('sun_double');
    expect(s7ok.round!.hands[1]).toHaveLength(5);
    expect(placeDoubleAction(s7ok, 2, 'double').ok).toBe(true);
    expect(s7ok.phase).toBe('playing');
    expect(s7ok.round!.doubleLevel).toBe(2);
    expect(s7ok.round!.hands[1]).toHaveLength(8);

    // Sun double decline emits the accepted Pass callout and records the bid (no silent turn).
    const s7pass = createMatchState('sun-double-pass', makePlayers(), {
      enableDeckCut: false,
      sunDoubleAt100Only: true,
    });
    startMatch(s7pass, () => 0.42);
    s7pass.scoreThem = 112;
    s7pass.scoreUs = 64;
    expect(placeBid(s7pass, 1, 'sun').ok).toBe(true);
    expect(s7pass.round!.biddingPhase).toBe('sun_double');
    expect(placeBid(s7pass, 2, 'pass').ok).toBe(true);
    expect(s7pass.round!.bids[s7pass.round!.bids.length - 1]).toMatchObject({
      seat: 2,
      action: 'pass',
    });
    expect(s7pass.callouts.some((c) => c.seat === 2 && c.text === 'بس')).toBe(true);
    expect(placeBid(s7pass, 0, 'pass').ok).toBe(true);
    expect(s7pass.phase).toBe('playing');

    // --- Doubled abnat tie -> doubling team loses (Hokm 81-81 & Sun 65-65); projects added after multiplier ---
    const hokmTie = computeRoundSummary({
      roundNumber: 1,
      mode: 'hokm',
      trumpSuit: 'spades',
      buyerSeat: 0,
      buyerTeam: 'us',
      doublerTeam: 'them',
      doubleLevel: 2,
      hokmOpenMode: 'closed',
      abnatUs: 81,
      abnatThem: 81,
      tricksWonUs: 4,
      tricksWonThem: 4,
      winningProjectsTeam: 'us',
      winningProjects: [
        { id: 'p-sira', type: 'sira', seat: 0, cards: [], abnat: 20, isFourOfAKind: false, topRankOrder: 5 },
      ],
      allDeclaredProjects: [],
      balootTeam: null,
      scoreUsBefore: 0,
      scoreThemBefore: 0,
      targetScore: 152,
    });
    // Doubling team ('them') loses the tie -> buyer ('us') wins 16*2 + 2 (sira after multiplier) = 34
    expect(hokmTie.pointsUs).toBe(34);
    expect(hokmTie.pointsThem).toBe(0);

    const sunTie = computeRoundSummary({
      roundNumber: 2,
      mode: 'sun',
      trumpSuit: null,
      buyerSeat: 0,
      buyerTeam: 'us',
      doublerTeam: 'them',
      doubleLevel: 2,
      hokmOpenMode: 'open',
      abnatUs: 65,
      abnatThem: 65,
      tricksWonUs: 4,
      tricksWonThem: 4,
      winningProjectsTeam: null,
      winningProjects: [],
      allDeclaredProjects: [],
      balootTeam: null,
      scoreUsBefore: 104,
      scoreThemBefore: 60,
      targetScore: 152,
    });
    // Doubling team ('them') loses Sun tie -> buyer ('us') wins 26*2 = 52
    expect(sunTie.pointsUs).toBe(52);
    expect(sunTie.pointsThem).toBe(0);

    // Deferred last trick hold (5s / all-tap window before round_over)
    const s5hold = setupPlayingQaydState();
    s5hold.round!.currentTrickIndex = 7;
    s5hold.round!.hands = {
      0: [createCard('spades', '7')],
      1: [createCard('spades', 'A')],
      2: [createCard('spades', '10')],
      3: [createCard('spades', '8')],
    };
    s5hold.round!.turnSeat = 1;
    s5hold.round!.currentTrickLead = 1;
    expect(playCard(s5hold, 1, 'A-spades', { deferLastTrickFinalize: true }).ok).toBe(true);
    expect(playCard(s5hold, 2, '10-spades', { deferLastTrickFinalize: true }).ok).toBe(true);
    expect(playCard(s5hold, 3, '8-spades', { deferLastTrickFinalize: true }).ok).toBe(true);
    const lastRes = playCard(s5hold, 0, '7-spades', { deferLastTrickFinalize: true });
    expect(lastRes.ok).toBe(true);
    expect(lastRes.isLastTrick).toBe(true);
    expect(s5hold.phase).toBe('playing');
    expect(s5hold.round!.awaitingLastTrickFinalize).toBe(true);
    // Bot must not crash or try to play when awaitingLastTrickFinalize / empty hand
    expect(chooseBotAction(s5hold, s5hold.round!.turnSeat)).toEqual({ kind: 'none' });
    expect(finalizePendingLastTrick(s5hold).ok).toBe(true);
    expect(s5hold.phase).toBe('round_over');

    // Confirm SAWA_MAX_CARDS_ERROR_AR & RANK_NAMES_AR use English digits only (no Arabic-Indic numerals)
    expect(SAWA_MAX_CARDS_ERROR_AR).toBe('عذراً.. لا يمكنك طلب السوا بأكثر من 4 أوراق.');
    expect(SAWA_MAX_CARDS_ERROR_AR).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/);
    for (const label of Object.values(RANK_NAMES_AR)) {
      expect(label).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/);
    }
  });

  it('partner can always override friend Hokm/Hokm2 with Sun (all dealers) and Ashkal (when dealer or dealer-left)', () => {
    for (const dealer of [0, 1, 2, 3] as Seat[]) {
      // R1 Hokm by friend (seat 2), partner is seat 0
      const r1Sun = createMatchState(`partner-r1-sun-${dealer}`, makePlayers(), { enableDeckCut: false });
      startMatch(r1Sun, () => 0.42);
      startRound(r1Sun, dealer, () => 0.42);
      // Advance fresh R1 turns until seat 2 (friend) speaks, then seat 2 bids hokm
      while (r1Sun.round!.turnSeat !== 2) {
        expect(placeBid(r1Sun, r1Sun.round!.turnSeat, 'pass').ok).toBe(true);
      }
      expect(placeBid(r1Sun, 2, 'hokm').ok).toBe(true);
      expect(r1Sun.round!.biddingPhase).toBe('hokm_ask');
      // Opponent seat 3 passes -> turn arrives at seat 0 (friend's partner, even if seat 0 passed earlier)
      expect(placeBid(r1Sun, 3, 'pass').ok).toBe(true);
      expect(r1Sun.round!.turnSeat).toBe(0);

      const allowed = getAllowedBidActions(r1Sun, 0);
      const isAshkalEligible = dealer === 0 || dealer === 1; // dealer (0) or dealer-left prevSeat(1)=0
      expect(allowed.actions).toContain('sun');
      expect(allowed.actions).not.toContain('double');
      if (isAshkalEligible) {
        expect(allowed.actions).toContain('ashkal');
      } else {
        expect(allowed.actions).not.toContain('ashkal');
      }

      // Partner overrides friend's Hokm with Sun
      expect(placeBid(r1Sun, 0, 'sun').ok).toBe(true);
      declineQablak(r1Sun);
      expect(r1Sun.phase).toBe('playing');
      expect(r1Sun.round!.mode).toBe('sun');
      expect(r1Sun.round!.buyerSeat).toBe(0);
      expect(r1Sun.round!.ashkalUsed).toBe(false);

      // R2 Hokm2 by friend (seat 2), partner (seat 0) overrides with Ashkal when eligible or Sun otherwise
      const r2 = createMatchState(`partner-r2-${dealer}`, makePlayers(), { enableDeckCut: false });
      startMatch(r2, () => 0.42);
      startRound(r2, dealer, () => 0.42);
      for (let i = 0; i < 4; i++) {
        expect(placeBid(r2, r2.round!.turnSeat, 'pass').ok).toBe(true);
      }
      expect(r2.round!.biddingPhase).toBe('r2_fresh');
      while (r2.round!.turnSeat !== 2) {
        expect(placeBid(r2, r2.round!.turnSeat, 'wala').ok).toBe(true);
      }
      expect(placeBid(r2, 2, 'hokm2').ok).toBe(true);
      expect(placeBid(r2, 3, 'pass').ok).toBe(true);
      expect(r2.round!.turnSeat).toBe(0);

      const allowedR2 = getAllowedBidActions(r2, 0);
      expect(allowedR2.actions).toContain('sun');
      expect(allowedR2.actions).not.toContain('double');
      if (isAshkalEligible) {
        expect(allowedR2.actions).toContain('ashkal');
        expect(placeBid(r2, 0, 'ashkal').ok).toBe(true);
        declineQablak(r2);
        expect(r2.phase).toBe('playing');
        expect(r2.round!.mode).toBe('sun');
        expect(r2.round!.buyerSeat).toBe(0);
        expect(r2.round!.ashkalUsed).toBe(true);
      } else {
        expect(allowedR2.actions).not.toContain('ashkal');
        expect(placeBid(r2, 0, 'ashkal').ok).toBe(false);
        expect(placeBid(r2, 0, 'sun').ok).toBe(true);
        declineQablak(r2);
        expect(r2.phase).toBe('playing');
        expect(r2.round!.mode).toBe('sun');
        expect(r2.round!.buyerSeat).toBe(0);
      }
    }
  });

  it('placeDoubleAction rejects unknown actions, invalid openMode, and fresh bidding phases', () => {
    const state = createMatchState('double-validation', makePlayers(), { enableDeckCut: false });
    startMatch(state, () => 0.42);
    // Fresh R1 bidding (r1_fresh) must never accept placeDoubleAction, not even pass
    expect(state.round!.biddingPhase).toBe('r1_fresh');
    expect(placeDoubleAction(state, 1, 'pass').ok).toBe(false);
    expect(placeDoubleAction(state, 1, 'double').ok).toBe(false);
    expect(placeDoubleAction(state, 1, 'bogus' as never).ok).toBe(false);
    expect(state.round!.turnSeat).toBe(1);
    expect(state.round!.biddingPhase).toBe('r1_fresh');

    // Move into HOKM_ASK: seat 1 bids hokm, seat 2 (opponent) is asked
    expect(placeBid(state, 1, 'hokm').ok).toBe(true);
    expect(state.round!.biddingPhase).toBe('hokm_ask');
    expect(state.round!.turnSeat).toBe(2);

    // Bogus action and invalid openMode must be rejected without silently passing
    expect(placeDoubleAction(state, 2, 'bogus' as never).ok).toBe(false);
    expect(placeDoubleAction(state, 2, 'double', 'invalid' as never).ok).toBe(false);
    expect(state.round!.biddingPhase).toBe('hokm_ask');
    expect(state.round!.turnSeat).toBe(2);

    // Valid double + closed transitions cleanly to triple for buyer (seat 1)
    expect(placeDoubleAction(state, 2, 'double', 'closed').ok).toBe(true);
    expect(state.round!.biddingPhase).toBe('triple');
    expect(state.round!.doubleLevel).toBe(2);
    expect(state.round!.hokmOpenMode).toBe('closed');
    expect(state.round!.doubleTurnSeat).toBe(1);

    // Bogus action during triple is rejected; explicit pass settles at x2 closed
    expect(placeDoubleAction(state, 1, 'bogus' as never).ok).toBe(false);
    expect(state.round!.biddingPhase).toBe('triple');
    expect(placeDoubleAction(state, 1, 'pass').ok).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.round!.doubleLevel).toBe(2);
    expect(state.round!.hokmOpenMode).toBe('closed');
  });
});

describe('Strategic Bot Discipline (عدم الشراء العشوائي)', () => {
  it('passes weak mediocre hands in Round 1 instead of blindly buying', () => {
    const state = createMatchState('bot-discipline', makePlayers(), {
      ruleMode: 'qayd',
      enableDeckCut: false,
    });
    startMatch(state, () => 0.33);
    // Give seat 1 a genuinely weak hand (no Aces, no J/9 of floor suit)
    state.round!.floorCard = createCard('spades', '8');
    state.round!.hands[1] = [
      createCard('spades', '7'),
      createCard('hearts', '7'),
      createCard('hearts', '8'),
      createCard('diamonds', '9'),
      createCard('clubs', 'Q'),
    ];
    state.round!.turnSeat = 1;
    const dec = chooseBotAction(state, 1);
    expect(dec).toEqual({ kind: 'bid', action: 'pass' });
  });
});

describe('Full Bot Match Simulation (صكة كاملة حتى 152)', () => {
  it('simulates a complete 152-point match with deck cut, bidding, doubling, and tricks without errors', () => {
    const players = makePlayers();
    players[0].isBot = true;
    const state = createMatchState('sim-room', players, {
      ruleMode: 'qayd',
      enableDeckCut: true,
      targetScore: 152,
    });

    // Deterministic LCG RNG
    let seed = 1234567;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    startMatch(state, rng);
    let safety = 0;

    while (state.phase !== 'match_over' && safety < 2500) {
      safety++;
      if (state.phase === 'round_over') {
        proceedAfterRound(state, rng);
        continue;
      }
      if (state.phase === 'kasho') {
        finishKasho(state, rng);
        continue;
      }
      if (state.phase === 'sawa_pending') {
        acceptPendingSawa(state);
        continue;
      }
      if (state.phase === 'qayd_verdict') {
        dismissQaydVerdict(state);
        continue;
      }
      const round = state.round!;
      const actor =
        state.phase === 'doubling' ? round.doubleTurnSeat! : round.turnSeat;
      const decision = chooseBotAction(state, actor);

      if (decision.kind === 'cut') {
        expect(performDeckCut(state, actor, decision.cutIndex).ok).toBe(true);
      } else if (decision.kind === 'bid') {
        expect(placeBid(state, actor, decision.action, decision.suit, rng).ok).toBe(true);
      } else if (decision.kind === 'double') {
        expect(placeDoubleAction(state, actor, decision.action, decision.openMode).ok).toBe(true);
      } else if (decision.kind === 'declare_projects') {
        expect(declareProjects(state, actor).ok).toBe(true);
      } else if (decision.kind === 'sawa') {
        expect(claimSawa(state, actor).ok).toBe(true);
      } else if (decision.kind === 'play') {
        expect(playCard(state, actor, decision.cardId).ok).toBe(true);
      } else {
        throw new Error(`Unexpected bot decision ${decision.kind} in phase ${state.phase}`);
      }
    }

    expect(state.phase).toBe('match_over');
    expect(state.winnerTeam).not.toBeNull();
    expect(Math.max(state.scoreUs, state.scoreThem)).toBeGreaterThanOrEqual(152);
    expect(state.history.length).toBeGreaterThan(0);
    // Sanity check deck cutting utility
    const sampleCut = cutDeck(
      [createCard('spades', '7'), createCard('spades', '8'), createCard('spades', '9'), createCard('spades', '10'), createCard('spades', 'J'), createCard('spades', 'Q'), createCard('spades', 'K'), createCard('spades', 'A')],
      4
    );
    expect(sampleCut[0].rank).toBe('J');
  });
});
