import {
  RANKS,
  SUITS,
  SUIT_NAMES_AR,
  SUIT_SYMBOLS,
  SUN_STRENGTH,
  createDeck,
  cutDeck,
  secureRandom,
  shuffleDeck,
  sortHand,
} from './deck.js';
import {
  PROJECT_LABELS_AR,
  createZeroProjectCounts,
  detectProjects,
  hasBaloot,
  matchDeclaredCountsToHand,
  resolveDeclaredProjects,
} from './projects.js';
import { canClaimSawa } from './sawa.js';
import { computeRoundSummary } from './scoring.js';
import {
  computeTrickAbnat,
  evaluateCardPlay,
  getCurrentTrickWinner,
  getLegalCards,
} from './tricks.js';
import {
  AllowedBiddingView,
  BidActionType,
  BiddingPhase,
  Callout,
  Card,
  ClientMatchView,
  ClientRoundView,
  DoubleActionType,
  GameMode,
  HokmOpenMode,
  MatchSettings,
  MatchState,
  Project,
  ProjectCounts,
  ProjectType,
  RoundState,
  Seat,
  SeatPlayer,
  Suit,
  Team,
  nextSeat,
  partnerOf,
  prevSeat,
  teamOf,
} from './types.js';

/** Most cards a Sawa may have in Limited (`guided`) mode. Free mode has no limit. */
const GUIDED_SAWA_MAX_CARDS = 4;
/** Limited mode Sawa >4 cards error (English digits only per project rule). */
export const SAWA_MAX_CARDS_ERROR_AR = 'عذراً.. لا يمكنك طلب السوا بأكثر من 4 أوراق.';

export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
  ruleMode: 'qayd',
  targetScore: 152,
  turnTimeoutSec: 15,
  sunDoubleAt100Only: true,
  enableDeckCut: false,
};

export const SAWA_CHALLENGE_TIMEOUT_MS = 5_000;

function addCallout(
  state: MatchState,
  seat: Seat,
  text: string,
  kind: Callout['kind']
): void {
  state.callouts = [
    ...state.callouts.slice(-11),
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seat,
      text,
      kind,
      createdAt: Date.now(),
    },
  ];
}

/**
 * Returns any cards in `card.suit` stronger than `card` (in non-trump Sun order)
 * that have not yet been played in earlier tricks or the current trick.
 * If empty (and `card.suit !== trumpSuit`), `card` is a true Ekka (أكة — live master of its suit).
 */
export function getHigherUnplayedNonTrumpCards(card: Card, round: RoundState): Card[] {
  const playedIds = new Set<string>();
  for (const ct of round.completedTricks) {
    for (const p of ct.plays) playedIds.add(p.card.id);
  }
  for (const p of round.currentTrick) {
    playedIds.add(p.card.id);
  }
  const myStrength = SUN_STRENGTH[card.rank];
  const higherUnplayed: Card[] = [];
  for (const rank of RANKS) {
    if (SUN_STRENGTH[rank] > myStrength) {
      const id = `${rank}-${card.suit}`;
      if (!playedIds.has(id)) {
        higherUnplayed.push({ id, suit: card.suit, rank });
      }
    }
  }
  return higherUnplayed;
}

/** A non-trump Ace is the Ekka already, so it is never announced. */
const isPlainAce = (card: Card, trumpSuit: Suit | null): boolean =>
  card.rank === 'A' && card.suit !== trumpSuit;

export function createMatchState(
  roomId: string,
  players: Record<Seat, SeatPlayer>,
  settings?: Partial<MatchSettings>
): MatchState {
  return {
    roomId,
    phase: 'waiting',
    settings: { ...DEFAULT_MATCH_SETTINGS, ...settings },
    players,
    scoreUs: 0,
    scoreThem: 0,
    winnerTeam: null,
    history: [],
    callouts: [],
    round: null,
  };
}

function dealFirstFive(deck: Card[], dealerSeat: Seat): {
  hands: Record<Seat, Card[]>;
  floorCard: Card;
  remaining: Card[];
} {
  const hands: Record<Seat, Card[]> = { 0: [], 1: [], 2: [], 3: [] };
  let idx = 0;

  // Deal 3 cards counter-clockwise starting right of dealer
  let seat = nextSeat(dealerSeat);
  for (let i = 0; i < 4; i++) {
    hands[seat].push(...deck.slice(idx, idx + 3));
    idx += 3;
    seat = nextSeat(seat);
  }
  // Deal 2 cards counter-clockwise
  seat = nextSeat(dealerSeat);
  for (let i = 0; i < 4; i++) {
    hands[seat].push(...deck.slice(idx, idx + 2));
    idx += 2;
    seat = nextSeat(seat);
  }

  const floorCard = deck[idx++];
  const remaining = deck.slice(idx); // 11 cards

  for (const s of [0, 1, 2, 3] as Seat[]) {
    hands[s] = sortHand(hands[s], null, null);
  }

  return { hands, floorCard, remaining };
}

export function startRound(
  state: MatchState,
  dealerSeat?: Seat,
  rng: () => number = secureRandom
): void {
  const prevRound = state.round;
  const roundNumber = prevRound ? prevRound.roundNumber + (prevRound.summary ? 1 : 0) : 1;
  const actualDealer: Seat =
    dealerSeat ?? (prevRound ? nextSeat(prevRound.dealerSeat) : 0);

  const deck = shuffleDeck(createDeck(), rng);
  const firstBidder = nextSeat(actualDealer);

  const round: RoundState = {
    roundNumber,
    dealNumber: (prevRound?.dealNumber ?? 0) + 1,
    dealerSeat: actualDealer,
    deckRemaining: deck,
    floorCard: null,
    hands: { 0: [], 1: [], 2: [], 3: [] },
    initialHands: { 0: [], 1: [], 2: [], 3: [] },
    turnSeat: state.settings.enableDeckCut ? prevSeat(actualDealer) : firstBidder,
    biddingPhase: 'r1_fresh',
    biddingRound: 1,
    r1FreshCount: 0,
    r2FreshCount: 0,
    bids: [],
    kashoSeat: null,
    hokmBidderSeat: null,
    hokmAskQueue: [],
    hokm2Pending: false,
    qablakPending: null,
    tentativeHokmSeat: null,
    tentativeHokmSuit: null,
    mode: null,
    trumpSuit: null,
    buyerSeat: null,
    buyerTeam: null,
    ashkalUsed: false,
    doubleLevel: 1,
    hokmOpenMode: 'open',
    doublerSeat: null,
    doubleTurnSeat: null,
    doublePassedSeats: [],
    awaitingOpenClosedChoice: false,
    availableProjects: { 0: [], 1: [], 2: [], 3: [] },
    announcedProjectCounts: {
      0: createZeroProjectCounts(),
      1: createZeroProjectCounts(),
      2: createZeroProjectCounts(),
      3: createZeroProjectCounts(),
    },
    declaredProjects: { 0: [], 1: [], 2: [], 3: [] },
    projectsResolved: false,
    winningProjectsTeam: null,
    winningProjects: [],
    placedProjectSeats: [],
    balootHolderSeat: null,
    balootDeclaredCount: 0,
    currentTrickIndex: 0,
    currentTrickLead: firstBidder,
    currentTrick: [],
    completedTricks: [],
    lastCompletedTrick: null,
    awaitingLastTrickFinalize: false,
    pendingSawa: null,
    violations: [],
    qaydSession: null,
    qaydResult: null,
    summary: null,
  };

  state.round = round;

  if (state.settings.enableDeckCut) {
    state.phase = 'cutting';
  } else {
    const dealt = dealFirstFive(deck, actualDealer);
    round.hands = dealt.hands;
    round.floorCard = dealt.floorCard;
    round.deckRemaining = dealt.remaining;
    state.phase = 'bidding_r1';
  }
}

export function startMatch(
  state: MatchState,
  rng: () => number = secureRandom
): void {
  state.scoreUs = 0;
  state.scoreThem = 0;
  state.winnerTeam = null;
  state.history = [];
  state.callouts = [];
  state.round = null;
  startRound(state, 0, rng);
}

/**
 * قص الورق — Player to the left of dealer cuts the deck before dealing.
 */
export function performDeckCut(
  state: MatchState,
  seat: Seat,
  cutIndex: number
): { ok: boolean; error?: string } {
  const round = state.round;
  if (!round || state.phase !== 'cutting') {
    return { ok: false, error: 'ليست مرحلة قص الورق' };
  }
  if (seat !== round.turnSeat) {
    return { ok: false, error: 'ليس دورك لقص الورق' };
  }

  const cut = cutDeck(round.deckRemaining, cutIndex);
  const dealt = dealFirstFive(cut, round.dealerSeat);
  round.hands = dealt.hands;
  round.floorCard = dealt.floorCard;
  round.deckRemaining = dealt.remaining;
  round.turnSeat = nextSeat(round.dealerSeat);
  state.phase = 'bidding_r1';
  addCallout(state, seat, 'قص الورق', 'info');
  return { ok: true };
}

/**
 * Ashkal (`أشكل`): Sun variant where the buyer gives the floor card to their partner.
 * Allowed only to the dealer or the player to the dealer's left (`prevSeat(dealer)`).
 *
 * Ashkal is offered to those seats in R1 fresh,
 * R2 fresh, answers to a Hokm call, and Qablak windows. Never on an Ace floor card.
 */
export function canBidAshkal(state: MatchState, seat: Seat): boolean {
  const round = state.round;
  if (!round || !round.floorCard || round.floorCard.rank === 'A') return false;
  if (
    round.biddingPhase !== 'r1_fresh' &&
    round.biddingPhase !== 'r2_fresh' &&
    round.biddingPhase !== 'hokm_ask' &&
    round.biddingPhase !== 'qablak'
  ) {
    return false;
  }
  return seat === round.dealerSeat || seat === prevSeat(round.dealerSeat);
}

const spokeInFirst = (round: RoundState, seat: Seat) => round.bids.some((b) => b.seat === seat && b.round === 1);

const hasKashoHand = (round: RoundState, seat: Seat) =>
  round.hands[seat].length === 5 && round.hands[seat].every((c) => c.rank === '7' || c.rank === '8' || c.rank === '9');

/** كاشو: a player on their first turn holding only 7/8/9 may call a redeal, also when someone has bought already. */
export function canCallKasho(state: MatchState, seat: Seat): boolean {
  const round = state.round;
  return Boolean(
    round &&
      state.phase === 'bidding_r1' &&
      round.biddingRound === 1 &&
      (round.biddingPhase === 'r1_fresh' || round.biddingPhase === 'hokm_ask' || round.biddingPhase === 'kasho_ask') &&
      round.turnSeat === seat &&
      !spokeInFirst(round, seat) &&
      hasKashoHand(round, seat)
  );
}

/** Who holds the purchase while others may still speak; over a double it is still whoever bought the Hokm. */
const buyerSoFar = (round: RoundState): Seat | null => round.hokmBidderSeat ?? round.kashoAsk?.by ?? null;

/** Against an opponent's purchase the كاشو calls itself. Before any purchase, or over a partner's, it is a choice. */
export function isKashoForced(state: MatchState, seat: Seat): boolean {
  if (!canCallKasho(state, seat)) return false;
  const buyer = buyerSoFar(state.round!);
  return buyer !== null && teamOf(buyer) !== teamOf(seat);
}

function callKasho(state: MatchState, seat: Seat): { ok: boolean; error?: string } {
  if (!canCallKasho(state, seat)) {
    return { ok: false, error: 'الكاشو متاح فقط إذا كانت أوراقك الخمس كلها 7 و8 و9' };
  }
  const round = state.round!;
  round.bids.push({ seat, round: 1, action: 'kasho' });
  round.kashoAsk = null;
  round.kashoSeat = seat;
  state.phase = 'kasho';
  addCallout(state, seat, 'كاشو!', 'kasho');
  return { ok: true };
}

/** A purchase ends the bidding: whoever had no turn yet and holds a كاشو is asked first. */
function askForKasho(state: MatchState, by: Seat, action: 'sun' | 'ashkal' | 'double'): boolean {
  const round = state.round!;
  round.kashoAsk = { by, action };
  const buyer = buyerSoFar(round)!;
  const holders =
    round.biddingRound === 1
      ? [1, 2, 3].map((n) => ((by + n) % 4) as Seat).filter((s) => !spokeInFirst(round, s) && hasKashoHand(round, s))
      : [];
  // An opponent of the buyer ends the deal anyway, so the partner need not be asked
  const seat = holders.find((s) => teamOf(s) !== teamOf(buyer)) ?? holders[0];
  if (seat === undefined) round.kashoAsk = null;
  if (seat === undefined) return false;
  round.biddingPhase = 'kasho_ask';
  state.phase = 'bidding_r1';
  round.turnSeat = seat;
  return true;
}

/** Everyone saw the cards of whoever called كاشو: the same dealer deals again, and the scores stay. */
export function finishKasho(state: MatchState, rng: () => number = secureRandom): { ok: boolean } {
  if (state.phase !== 'kasho' || !state.round) return { ok: false };
  startRound(state, state.round.dealerSeat, rng);
  return { ok: true };
}

/** Bid priority: 0 = dealer's right (speaks first) ... 3 = dealer (speaks last). */
function bidOrder(dealerSeat: Seat, seat: Seat): number {
  return (seat - dealerSeat + 3) % 4;
}

/** Opponents of `caller` who outrank them in bid order, highest priority first. */
function earlierOpponents(dealerSeat: Seat, caller: Seat): Seat[] {
  return ([0, 1, 2, 3] as Seat[])
    .filter(
      (s) =>
        teamOf(s) !== teamOf(caller) && bidOrder(dealerSeat, s) < bidOrder(dealerSeat, caller)
    )
    .sort((a, b) => bidOrder(dealerSeat, a) - bidOrder(dealerSeat, b));
}

/**
 * Pure helper computing the exact legal bidding/doubling actions for `seat`
 * In the current authoritative state.
 * Returns empty arrays for all non-speakers and outside bidding/doubling phases.
 */
export function getAllowedBidActions(state: MatchState, seat: Seat): AllowedBiddingView {
  const round = state.round;
  if (
    !round ||
    round.biddingPhase === 'settled' ||
    (state.phase !== 'bidding_r1' &&
      state.phase !== 'bidding_hokm_confirm' &&
      state.phase !== 'bidding_r2' &&
      state.phase !== 'doubling')
  ) {
    return { actions: [], suits: [] };
  }

  const activeSeat = state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
  if (seat !== activeSeat) {
    return { actions: [], suits: [] };
  }
  if (isKashoForced(state, seat)) return { actions: ['kasho'], suits: [] };

  switch (round.biddingPhase) {
    case 'r1_fresh': {
      const actions: BidActionType[] = ['pass', 'hokm', 'sun'];
      if (canBidAshkal(state, seat)) actions.push('ashkal');
      if (canCallKasho(state, seat)) actions.push('kasho');
      return { actions, suits: [] };
    }
    case 'r2_fresh': {
      const actions: BidActionType[] = ['wala', 'hokm2', 'sun'];
      if (canBidAshkal(state, seat)) actions.push('ashkal');
      return { actions, suits: [] };
    }
    case 'hokm_ask': {
      // Button table: once a Hokm/Hokm2 bid is live, the response button is
      // always Pass (بس) — Wala (ولا) is only the fresh Round-2 "I don't want to buy" option.
      const actions: BidActionType[] = ['pass', 'sun'];
      if (canCallKasho(state, seat)) actions.push('kasho');
      // An Ashkal-eligible seat can call Ashkal
      // while a Hokm/Hokm2 bid is live, same as Sun but with the floor card going to their partner.
      if (canBidAshkal(state, seat)) {
        actions.push('ashkal');
      }
      // Only opposing team of Hokm bidder may Double during HOKM_ASK (never partner).
      if (round.hokmBidderSeat !== null && teamOf(seat) !== teamOf(round.hokmBidderSeat)) {
        actions.push('double');
      }
      return { actions, suits: [] };
    }
    case 'kasho_ask': {
      return { actions: ['pass', 'kasho'], suits: [] };
    }
    case 'hokm_confirm': {
      return { actions: ['confirm_hokm', 'to_sun'], suits: [] };
    }
    case 'qablak': {
      const actions: BidActionType[] = ['qablak', 'pass'];
      // Sun double is never offered here: ownership must be final first (see `sun_double`).
      if (canBidAshkal(state, seat)) actions.push('ashkal');
      return { actions, suits: [] };
    }
    case 'double_open_choice':
    case 'four_open_choice': {
      return { actions: ['hokm_open', 'hokm_close'], suits: [] };
    }
    case 'triple': {
      if (round.hokm2Pending) {
        // R2 Hokm2: buyer either names the trump now (accepting the current double level)
        // Or raises to Triple. There is no separate Pass button in the table.
        return {
          actions: ['name_suit', 'triple'],
          suits: SUITS.filter((s) => s !== round.floorCard?.suit),
        };
      }
      return { actions: ['triple', 'pass'], suits: [] };
    }
    case 'four': {
      return { actions: ['four', 'pass'], suits: [] };
    }
    case 'qahwa': {
      if (round.hokm2Pending) {
        // R2 Hokm2 after Four: buyer either names the trump (accepting x4) or calls Qahwa.
        return {
          actions: ['name_suit', 'qahwa'],
          suits: SUITS.filter((s) => s !== round.floorCard?.suit),
        };
      }
      return { actions: ['qahwa', 'pass'], suits: [] };
    }
    case 'hokm2_suit': {
      const suits = SUITS.filter((s) => s !== round.floorCard?.suit);
      // To Sun allowed when no double occurred; once doubled, Hokm is settled and suit must be named.
      // Undoubled states 21-24 = 3 suits+ToSun; after Qahwa/ladder states 51-54 = suits only.
      // The interleaved Double/Triple/Qahwa suit groups are handled in the triple/qahwa cases above.
      const actions: BidActionType[] =
        round.doubleLevel === 1 ? ['name_suit', 'to_sun'] : ['name_suit'];
      return { actions, suits };
    }
    case 'hokm2_double':
    case 'sun_double': {
      return { actions: ['double', 'pass'], suits: [] };
    }
    default:
      return { actions: [], suits: [] };
  }
}

/**
 * Deals the floor card + remaining 2/3 cards (5 -> 8 cards per player),
 * sorts hands for the contract, detects server-side projects & Baloot, and starts play.
 */
function dealRemainingCardsAndEnterPlay(state: MatchState): void {
  const round = state.round!;
  const mode = round.mode!;
  const trumpSuit = round.trumpSuit;
  const buyerSeat = round.buyerSeat!;
  const floorRecipient = round.ashkalUsed ? partnerOf(buyerSeat) : buyerSeat;

  if (round.deckRemaining.length > 0) {
    let idx = 0;
    let seat = nextSeat(round.dealerSeat);

    for (let i = 0; i < 4; i++) {
      if (seat === floorRecipient && round.floorCard) {
        round.hands[seat].push(round.floorCard, ...round.deckRemaining.slice(idx, idx + 2));
        idx += 2;
      } else {
        round.hands[seat].push(...round.deckRemaining.slice(idx, idx + 3));
        idx += 3;
      }
      seat = nextSeat(seat);
    }
    round.deckRemaining = [];
  }

  for (const s of [0, 1, 2, 3] as Seat[]) {
    round.hands[s] = sortHand(round.hands[s], mode, trumpSuit);
    round.initialHands[s] = [...round.hands[s]];
    round.availableProjects[s] = detectProjects(round.hands[s], mode, s);
    if (hasBaloot(round.hands[s], mode, trumpSuit)) {
      round.balootHolderSeat = s;
    }
  }

  state.phase = 'playing';
  round.biddingPhase = 'settled';
  const firstPlayer = nextSeat(round.dealerSeat);
  round.currentTrickIndex = 0;
  round.currentTrickLead = firstPlayer;
  round.turnSeat = firstPlayer;
  round.doubleTurnSeat = null;
  round.awaitingOpenClosedChoice = false;
  round.qablakPending = null;
  round.hokmAskQueue = [];
}

/**
 * Sun/Ashkal doubling is possible only when the score condition holds:
 * buying team >= 100 and the other team < 100 (server setting may disable the check for tests).
 */
function isSunDoubleAllowedForBuyer(state: MatchState, buyerSeat: Seat): boolean {
  const buyerTeam = teamOf(buyerSeat);
  const buyerTeamScore = buyerTeam === 'us' ? state.scoreUs : state.scoreThem;
  const defenderTeamScore = buyerTeam === 'us' ? state.scoreThem : state.scoreUs;
  return (
    !state.settings.sunDoubleAt100Only ||
    (buyerTeamScore >= 100 && defenderTeamScore < 100)
  );
}

/** Both opponents of the buyer may double, one after the other. */
function askForDouble(state: MatchState, phase: 'sun_double' | 'hokm2_double', buyerSeat: Seat): void {
  const round = state.round!;
  const firstDefender = nextSeat(buyerSeat);
  state.phase = 'doubling';
  round.biddingPhase = phase;
  round.doublerSeat = null;
  round.doubleTurnSeat = firstDefender;
  round.turnSeat = firstDefender;
  round.doublePassedSeats = [];
  round.awaitingOpenClosedChoice = false;
}

/**
 * Settles a Sun/Ashkal buy after Qablak resolves, or directly (buyer ToSun). Sun double is a single ×2 (no triple/four/qahwa); otherwise it deals the
 * remaining cards and starts play immediately.
 */
function settleSunOrAshkal(
  state: MatchState,
  buyerSeat: Seat,
  ashkalUsed: boolean
): void {
  const round = state.round!;
  round.mode = 'sun';
  round.trumpSuit = null;
  round.buyerSeat = buyerSeat;
  round.buyerTeam = teamOf(buyerSeat);
  round.ashkalUsed = ashkalUsed;
  round.qablakPending = null;
  round.hokmBidderSeat = null;
  round.hokmAskQueue = [];
  round.hokm2Pending = false;
  round.tentativeHokmSeat = null;
  round.tentativeHokmSuit = null;

  const sunDoublingAllowed = isSunDoubleAllowedForBuyer(state, buyerSeat);

  if (sunDoublingAllowed) {
    askForDouble(state, 'sun_double', buyerSeat);
  } else {
    dealRemainingCardsAndEnterPlay(state);
  }
}

/**
 * Opens the Qablak (`قبلك`) window after a non-buyer Sun/Ashkal.
 *
 * Priority follows bid order (dealer's right first, dealer last): every opponent earlier than the
 * caller is asked, highest priority first. A seat that takes it becomes the new caller, so an even
 * earlier opponent may take it in turn. The caller's order decreases, so the chain ends.
 * With nobody left to ask, the buy settles. Buyer ToSun never opens this window.
 */
function enterSunOrAshkalWithQablak(
  state: MatchState,
  callerSeat: Seat,
  ashkalUsed: boolean,
  declinedSeats: Seat[] = []
): void {
  const round = state.round!;
  round.hokmBidderSeat = null;
  round.hokmAskQueue = [];
  round.hokm2Pending = false;
  round.tentativeHokmSeat = null;
  round.tentativeHokmSuit = null;
  if (askForKasho(state, callerSeat, ashkalUsed ? 'ashkal' : 'sun')) return;

  const [eligibleSeat, ...queue] = earlierOpponents(round.dealerSeat, callerSeat).filter(
    (s) => !declinedSeats.includes(s)
  );
  if (eligibleSeat === undefined) {
    settleSunOrAshkal(state, callerSeat, ashkalUsed);
    return;
  }

  round.qablakPending = {
    originalSeat: callerSeat,
    eligibleSeat,
    queue,
    declinedSeats,
    ashkalUsed,
    biddingRound: round.biddingRound,
  };
  round.biddingPhase = 'qablak';
  state.phase = round.biddingRound === 1 ? 'bidding_r1' : 'bidding_r2';
  round.turnSeat = eligibleSeat;
  round.doubleTurnSeat = null;
}

/** Double settles Hokm at once, and the doubler chooses open or closed. */
function enterHokmDouble(state: MatchState, seat: Seat): void {
  const round = state.round!;
  const hokmBidder = round.hokmBidderSeat!;
  if (askForKasho(state, seat, 'double')) return;
  round.mode = 'hokm';
  round.buyerSeat = hokmBidder;
  round.buyerTeam = teamOf(hokmBidder);
  round.trumpSuit = round.hokm2Pending ? null : (round.floorCard?.suit ?? null);
  round.ashkalUsed = false;
  round.hokmAskQueue = [];
  round.doublerSeat = seat;
  round.doubleLevel = 2;
  round.doubleTurnSeat = seat;
  round.turnSeat = seat;
  round.awaitingOpenClosedChoice = true;
  round.biddingPhase = 'double_open_choice';
  state.phase = 'doubling';
}

/**
 * Completes the Hokm doubling ladder:
 * - If R2 Hokm2 (`hokm2Pending`), transitions to `hokm2_suit` so buyer names one of the 3 non-floor suits.
 * - If R1 Hokm, settles with floor suit and deals remaining 3 cards to enter play.
 */
function finishHokmDoublingLadder(state: MatchState): void {
  const round = state.round!;
  round.doubleTurnSeat = null;
  round.awaitingOpenClosedChoice = false;

  if (round.hokm2Pending && round.hokmBidderSeat !== null) {
    round.biddingPhase = 'hokm2_suit';
    state.phase = 'bidding_r2';
    round.turnSeat = round.hokmBidderSeat;
    return;
  }

  round.mode = 'hokm';
  round.trumpSuit = round.trumpSuit ?? round.floorCard?.suit ?? null;
  dealRemainingCardsAndEnterPlay(state);
}

/**
 * Settles an R2 Hokm2 (`حكم ثاني`) by naming one of the three non-floor suits.
 *
 * Button table (states 31-34 / 41-44 / 51-54):
 * - after a Double the buyer sees [3 suits] + Triple (no Pass);
 * - after Four the buyer sees [3 suits] + Qahwa (no Pass);
 * - after Qahwa / after the ladder ends the buyer sees [3 suits] only.
 * Choosing a suit settles Hokm at the current double level/open mode and ends the ladder.
 * That is intentionally different from R1 Hokm, whose trump is fixed to the floor suit.
 * Without a Double before, both opponents may still double now that they know the suit.
 */
function settleHokm2Suit(
  state: MatchState,
  seat: Seat,
  chosenSuit: Suit | undefined
): { ok: boolean; error?: string } {
  const round = state.round!;
  if (!chosenSuit || !SUITS.includes(chosenSuit)) {
    return { ok: false, error: 'يجب اختيار نوع الحكم' };
  }
  if (round.floorCard && chosenSuit === round.floorCard.suit) {
    return { ok: false, error: 'لا يجوز اختيار نفس نوع ورقة الأرض في الحكم الثاني' };
  }

  round.bids.push({ seat, round: 2, action: 'name_suit', suit: chosenSuit });
  round.mode = 'hokm';
  round.trumpSuit = chosenSuit;
  round.tentativeHokmSuit = chosenSuit;
  round.buyerSeat = seat;
  round.buyerTeam = teamOf(seat);
  round.ashkalUsed = false;
  round.hokm2Pending = false;
  round.qablakPending = null;
  addCallout(
    state,
    seat,
    `${SUIT_NAMES_AR[chosenSuit]} ${SUIT_SYMBOLS[chosenSuit]}`,
    'bid'
  );
  if (round.doubleLevel === 1) {
    askForDouble(state, 'hokm2_double', seat);
  } else {
    dealRemainingCardsAndEnterPlay(state);
  }
  return { ok: true };
}

/**
 * Bidding + doubling transition function (5-card hands).
 * Sub-states:
 *   r1_fresh -> hokm_ask -> hokm_confirm | double_open_choice -> triple -> four -> four_open_choice -> qahwa
 *   r2_fresh -> hokm_ask -> hokm2_suit   | double_open_choice -> ... -> hokm2_suit
 *   hokm2_suit (nobody doubled) -> hokm2_double -> playing | double_open_choice -> triple -> ...
 *   first sun / ashkal / double -> kasho_ask (only whoever had no turn yet and holds a كاشو) -> as below
 *   non-buyer sun / ashkal -> qablak (earlier opponents) -> sun_double -> playing
 *   buyer to_sun -> sun_double -> playing (no Qablak window)
 */
export function placeBid(
  state: MatchState,
  seat: Seat,
  action: BidActionType,
  chosenSuit?: Suit,
  rng: () => number = secureRandom
): { ok: boolean; error?: string } {
  const round = state.round;
  if (
    !round ||
    round.biddingPhase === 'settled' ||
    (state.phase !== 'bidding_r1' &&
      state.phase !== 'bidding_hokm_confirm' &&
      state.phase !== 'bidding_r2' &&
      state.phase !== 'doubling')
  ) {
    return { ok: false, error: 'ليست مرحلة المشترى' };
  }

  const activeSeat =
    state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
  if (seat !== activeSeat) {
    return { ok: false, error: 'ليس دورك في المشترى' };
  }

  if (isKashoForced(state, seat) && action !== 'kasho') {
    return { ok: false, error: 'معك كاشو والخصم شرا: الورق يتوزع من جديد' };
  }

  const bp = round.biddingPhase;

  // --- 1. R1_FRESH (`أول`) ---
  if (bp === 'r1_fresh') {
    const norm = action === 'wala' ? 'pass' : action;
    if (norm === 'kasho') {
      return callKasho(state, seat);
    }
    if (norm !== 'sun' && norm !== 'hokm' && norm !== 'pass' && norm !== 'ashkal') {
      return { ok: false, error: 'خيار غير متاح في الجولة الأولى' };
    }
    if (norm === 'ashkal' && !canBidAshkal(state, seat)) {
      return { ok: false, error: 'أشكل متاح للموزع أو اللاعب على يسار الموزع فقط' };
    }

    round.bids.push({ seat, round: 1, action: norm });
    round.r1FreshCount += 1;

    if (norm === 'sun') {
      addCallout(state, seat, 'صن!', 'bid');
      enterSunOrAshkalWithQablak(state, seat, false);
      return { ok: true };
    }

    if (norm === 'ashkal') {
      addCallout(state, seat, 'أشكل!', 'bid');
      enterSunOrAshkalWithQablak(state, seat, true);
      return { ok: true };
    }

    if (norm === 'hokm') {
      round.hokmBidderSeat = seat;
      round.hokm2Pending = false;
      round.tentativeHokmSeat = seat;
      round.tentativeHokmSuit = round.floorCard?.suit ?? null;
      round.hokmAskQueue = [nextSeat(seat), partnerOf(seat), prevSeat(seat)];
      round.biddingPhase = 'hokm_ask';
      round.turnSeat = round.hokmAskQueue[0];
      const sym = round.floorCard ? SUIT_SYMBOLS[round.floorCard.suit] : '';
      addCallout(state, seat, `حكم ${sym}`, 'bid');
      return { ok: true };
    }

    // Pass (`بس`)
    addCallout(state, seat, 'بس', 'bid');
    if (round.r1FreshCount >= 4) {
      // All 4 passed R1 -> start R2 (`ثاني`) from dealer's right
      round.biddingRound = 2;
      round.biddingPhase = 'r2_fresh';
      round.r2FreshCount = 0;
      state.phase = 'bidding_r2';
      round.turnSeat = nextSeat(round.dealerSeat);
    } else {
      round.turnSeat = nextSeat(seat);
    }
    return { ok: true };
  }

  // --- 2. R2_FRESH (`ثاني`) ---
  if (bp === 'r2_fresh') {
    const norm = action === 'pass' ? 'wala' : action;
    if (norm !== 'sun' && norm !== 'hokm2' && norm !== 'wala' && norm !== 'ashkal') {
      return { ok: false, error: 'استخدم حكم ثاني أو صن أو ولا في الجولة الثانية' };
    }
    if (norm === 'ashkal' && !canBidAshkal(state, seat)) {
      return { ok: false, error: 'أشكل متاح للموزع أو اللاعب على يسار الموزع فقط' };
    }

    // Important: Hokm2 is unnamed at bid time (do not store suit yet)
    round.bids.push({ seat, round: 2, action: norm });
    round.r2FreshCount += 1;

    if (norm === 'sun') {
      addCallout(state, seat, 'صن!', 'bid');
      enterSunOrAshkalWithQablak(state, seat, false);
      return { ok: true };
    }

    if (norm === 'ashkal') {
      addCallout(state, seat, 'أشكل!', 'bid');
      enterSunOrAshkalWithQablak(state, seat, true);
      return { ok: true };
    }

    if (norm === 'hokm2') {
      round.hokmBidderSeat = seat;
      round.hokm2Pending = true;
      round.tentativeHokmSeat = seat;
      round.tentativeHokmSuit = null; // unnamed until hokm2_suit
      round.trumpSuit = null;
      round.hokmAskQueue = [nextSeat(seat), partnerOf(seat), prevSeat(seat)];
      round.biddingPhase = 'hokm_ask';
      round.turnSeat = round.hokmAskQueue[0];
      addCallout(state, seat, 'حكم ثاني', 'bid');
      return { ok: true };
    }

    // Wala (`ولا`)
    addCallout(state, seat, 'ولا', 'bid');
    if (round.r2FreshCount >= 4) {
      addCallout(state, round.dealerSeat, 'الكل ولا — توزيع جديد', 'info');
      startRound(state, nextSeat(round.dealerSeat), rng);
    } else {
      round.turnSeat = nextSeat(seat);
    }
    return { ok: true };
  }

  // --- 3. HOKM_ASK (other 3 seats asked in order after R1 Hokm or R2 Hokm2) ---
  if (bp === 'hokm_ask') {
    const passAction: BidActionType = 'pass';
    const norm = action === 'pass' || action === 'wala' ? passAction : action;
    const hokmBidder = round.hokmBidderSeat!;

    if (norm === 'kasho') return callKasho(state, seat);

    if (norm === 'ashkal') {
      if (!canBidAshkal(state, seat)) {
        return { ok: false, error: 'أشكل متاح للموزع أو اللاعب على يسار الموزع فقط' };
      }
      // Non-buyer Ashkal supersedes the live Hokm/Hokm2 and opens the BeforeSun (Qablak) window.
      round.bids.push({ seat, round: round.biddingRound, action: 'ashkal' });
      addCallout(state, seat, 'أشكل!', 'bid');
      enterSunOrAshkalWithQablak(state, seat, true);
      return { ok: true };
    }

    if (norm === 'sun') {
      round.bids.push({ seat, round: round.biddingRound, action: 'sun' });
      addCallout(state, seat, 'صن!', 'bid');
      enterSunOrAshkalWithQablak(state, seat, false);
      return { ok: true };
    }

    if (norm === 'double') {
      if (teamOf(seat) === teamOf(hokmBidder)) {
        return { ok: false, error: 'لا يمكن لخوي المشتري تدبيل الحكم' };
      }
      // Double settles Hokm immediately (no buyer confirm turn) and enters open/closed choice for doubler
      round.bids.push({ seat, round: round.biddingRound, action: 'double' });
      enterHokmDouble(state, seat);
      addCallout(state, seat, 'دبل!', 'double');
      return { ok: true };
    }

    if (norm === passAction) {
      round.bids.push({ seat, round: round.biddingRound, action: passAction });
      addCallout(state, seat, 'بس', 'bid');
      round.hokmAskQueue = round.hokmAskQueue.slice(1);

      if (round.hokmAskQueue.length > 0) {
        round.turnSeat = round.hokmAskQueue[0];
      } else if (round.hokm2Pending) {
        // All 3 passed after R2 Hokm2 -> Hokm2 buyer names one of the 3 non-floor suits (or To Sun)
        round.biddingPhase = 'hokm2_suit';
        state.phase = 'bidding_r2';
        round.turnSeat = hokmBidder;
      } else {
        // All 3 passed after R1 Hokm -> required Hokm buyer confirmation turn even if DEALER
        round.biddingPhase = 'hokm_confirm';
        state.phase = 'bidding_hokm_confirm';
        round.turnSeat = hokmBidder;
      }
      return { ok: true };
    }

    return { ok: false, error: 'يمكنك فقط اختيار صن أو دبل (للخصم) أو بس/ولا' };
  }

  // --- KASHO_ASK (someone bought, and this player had no turn yet) ---
  if (bp === 'kasho_ask') {
    if (action === 'kasho') return callKasho(state, seat);
    if ((action !== 'pass' && action !== 'wala') || !round.kashoAsk) {
      return { ok: false, error: 'يمكنك فقط اختيار كاشو أو بس' };
    }
    round.bids.push({ seat, round: 1, action: 'pass' });
    addCallout(state, seat, 'بس', 'bid');
    const { by, action: bought } = round.kashoAsk;
    if (bought === 'double') enterHokmDouble(state, by);
    else enterSunOrAshkalWithQablak(state, by, bought === 'ashkal');
    return { ok: true };
  }

  // --- 4. HOKM_BUYER_CONFIRM (R1 only, exclusive to hokmBidderSeat, required even if dealer) ---
  if (bp === 'hokm_confirm') {
    if (seat !== round.hokmBidderSeat) {
      return { ok: false, error: 'فقط مشتري الحكم يمكنه التأكيد أو قلبها صن' };
    }
    const norm =
      action === 'hokm' ? 'confirm_hokm' : action === 'sun' ? 'to_sun' : action;

    if (norm === 'confirm_hokm') {
      if (!round.floorCard) return { ok: false, error: 'لا توجد ورقة أرض' };
      round.bids.push({ seat, round: 1, action: 'confirm_hokm' });
      round.mode = 'hokm';
      round.trumpSuit = round.floorCard.suit;
      round.buyerSeat = seat;
      round.buyerTeam = teamOf(seat);
      round.ashkalUsed = false;
      round.hokmOpenMode = 'open';
      round.doubleLevel = 1;
      addCallout(state, seat, `تأكيد حكم ${SUIT_SYMBOLS[round.floorCard.suit]}`, 'bid');
      dealRemainingCardsAndEnterPlay(state);
      return { ok: true };
    }

    if (norm === 'to_sun') {
      round.bids.push({ seat, round: 1, action: 'to_sun' });
      addCallout(state, seat, 'يقلب صن!', 'bid');
      // ToSun by the current buyer does not open a BeforeSun/Qablak
      // window. Only a non-buyer Sun/Ashkal call triggers the BeforeSun window.
      settleSunOrAshkal(state, seat, false);
      return { ok: true };
    }

    return { ok: false, error: 'يمكنك فقط تأكيد حكم أو يقلب صن' };
  }

  // --- 5. QABLAK (`قبلك`) — every earlier opponent, highest priority first ---
  if (bp === 'qablak') {
    const pending = round.qablakPending;
    if (!pending || seat !== pending.eligibleSeat) {
      return { ok: false, error: 'ليس دورك في قبلك' };
    }

    if (action === 'qablak') {
      round.bids.push({ seat, round: pending.biddingRound, action: 'qablak' });
      addCallout(state, seat, 'قبلك!', 'bid');
      // Always a plain Sun, also over an Ashkal: the new buyer keeps the floor card
      enterSunOrAshkalWithQablak(state, seat, false, pending.declinedSeats);
      return { ok: true };
    }

    if (action === 'ashkal') {
      if (!canBidAshkal(state, seat)) {
        return { ok: false, error: 'أشكل متاح للموزع أو اللاعب على يسار الموزع فقط' };
      }
      round.bids.push({ seat, round: pending.biddingRound, action: 'ashkal' });
      addCallout(state, seat, 'أشكل!', 'bid');
      enterSunOrAshkalWithQablak(state, seat, true, pending.declinedSeats);
      return { ok: true };
    }

    if (action === 'pass' || action === 'wala') {
      round.bids.push({ seat, round: pending.biddingRound, action: 'pass' });
      addCallout(state, seat, 'بس', 'bid');
      enterSunOrAshkalWithQablak(state, pending.originalSeat, pending.ashkalUsed, [
        ...pending.declinedSeats,
        seat,
      ]);
      return { ok: true };
    }

    return { ok: false, error: 'في نافذة قبلك يمكنك فقط اختيار قبلك أو بس' };
  }

  // --- 6. DOUBLE_OPEN_CHOICE (doublerSeat chooses `دبل مفتوح` / `دبل مقفل`) ---
  if (bp === 'double_open_choice') {
    if (seat !== round.doublerSeat) {
      return { ok: false, error: 'فقط المدبّل يحدد دبل مفتوح أو مقفل' };
    }
    if (action !== 'hokm_open' && action !== 'hokm_close') {
      return { ok: false, error: 'اختر دبل مفتوح أو دبل مقفل' };
    }
    round.hokmOpenMode = action === 'hokm_open' ? 'open' : 'closed';
    round.awaitingOpenClosedChoice = false;
    round.bids.push({ seat, round: round.biddingRound, action });
    addCallout(state, seat, action === 'hokm_open' ? 'دبل مفتوح' : 'دبل مقفل', 'double');

    // Next: buyerSeat only decides Triple (`ثري`) or decline
    round.biddingPhase = 'triple';
    round.turnSeat = round.buyerSeat!;
    round.doubleTurnSeat = round.buyerSeat!;
    return { ok: true };
  }

  // --- 7. TRIPLE (buyerSeat only — forced open if called) ---
  if (bp === 'triple') {
    if (seat !== round.buyerSeat) {
      return { ok: false, error: 'فقط المشتري يحق له طلب ثري' };
    }
    if (round.hokm2Pending && action === 'name_suit') {
      // Hokm2 buyer settles Hokm by naming the trump instead of raising to Triple.
      return settleHokm2Suit(state, seat, chosenSuit);
    }
    if (action === 'triple') {
      round.doubleLevel = 3;
      round.hokmOpenMode = 'open'; // Forced open on Triple
      round.bids.push({ seat, round: round.biddingRound, action: 'triple' });
      addCallout(state, seat, 'ثري!', 'double');
      // Next: original doublerSeat only decides Four (`فور`) or decline
      const doubler = round.doublerSeat!;
      round.biddingPhase = 'four';
      round.turnSeat = doubler;
      round.doubleTurnSeat = doubler;
      return { ok: true };
    }
    if (!round.hokm2Pending && (action === 'pass' || action === 'wala')) {
      round.bids.push({ seat, round: round.biddingRound, action: 'pass' });
      addCallout(state, seat, 'بس', 'bid');
      finishHokmDoublingLadder(state);
      return { ok: true };
    }
    if (round.hokm2Pending) {
      return { ok: false, error: 'اختر نوع الحكم أو ثري' };
    }
    return { ok: false, error: 'يمكنك اختيار ثري أو بس' };
  }

  // --- 8. FOUR (original doublerSeat only) ---
  if (bp === 'four') {
    if (seat !== round.doublerSeat) {
      return { ok: false, error: 'فقط المدبّل يحق له طلب فور' };
    }
    if (action === 'four') {
      round.doubleLevel = 4;
      round.bids.push({ seat, round: round.biddingRound, action: 'four' });
      addCallout(state, seat, 'فور!', 'double');
      // Doubler chooses Open or Closed for this Four (latest choice stands)
      round.biddingPhase = 'four_open_choice';
      round.awaitingOpenClosedChoice = true;
      round.turnSeat = seat;
      round.doubleTurnSeat = seat;
      return { ok: true };
    }
    if (action === 'pass' || action === 'wala') {
      round.bids.push({ seat, round: round.biddingRound, action: 'pass' });
      addCallout(state, seat, 'بس', 'bid');
      // Stays ×3 open
      finishHokmDoublingLadder(state);
      return { ok: true };
    }
    return { ok: false, error: 'يمكنك اختيار فور أو بس' };
  }

  // --- 9. FOUR_OPEN_CHOICE (doublerSeat chooses open/closed for Four) ---
  if (bp === 'four_open_choice') {
    if (seat !== round.doublerSeat) {
      return { ok: false, error: 'فقط المدبّل يحدد فور مفتوح أو مقفل' };
    }
    if (action !== 'hokm_open' && action !== 'hokm_close') {
      return { ok: false, error: 'اختر فور مفتوح أو فور مقفل' };
    }
    round.hokmOpenMode = action === 'hokm_open' ? 'open' : 'closed';
    round.awaitingOpenClosedChoice = false;
    round.bids.push({ seat, round: round.biddingRound, action });
    addCallout(state, seat, action === 'hokm_open' ? 'فور مفتوح' : 'فور مقفل', 'double');

    // Next: buyerSeat only decides Qahwa (`قهوة`) or decline
    round.biddingPhase = 'qahwa';
    round.turnSeat = round.buyerSeat!;
    round.doubleTurnSeat = round.buyerSeat!;
    return { ok: true };
  }

  // --- 10. QAHWA (buyerSeat only — forced open, winner wins whole match) ---
  if (bp === 'qahwa') {
    if (seat !== round.buyerSeat) {
      return { ok: false, error: 'فقط المشتري يحق له طلب قهوة' };
    }
    if (round.hokm2Pending && action === 'name_suit') {
      // Hokm2 buyer settles Hokm at x4 by naming the trump instead of calling Qahwa.
      return settleHokm2Suit(state, seat, chosenSuit);
    }
    if (action === 'qahwa') {
      round.doubleLevel = 'gahwa';
      round.hokmOpenMode = 'open'; // Forced open on Qahwa
      round.bids.push({ seat, round: round.biddingRound, action: 'qahwa' });
      addCallout(state, seat, 'قهوة!', 'double');
      finishHokmDoublingLadder(state);
      return { ok: true };
    }
    if (!round.hokm2Pending && (action === 'pass' || action === 'wala')) {
      round.bids.push({ seat, round: round.biddingRound, action: 'pass' });
      addCallout(state, seat, 'بس', 'bid');
      // Stays ×4 with Four's open/closed choice
      finishHokmDoublingLadder(state);
      return { ok: true };
    }
    if (round.hokm2Pending) {
      return { ok: false, error: 'اختر نوع الحكم أو قهوة' };
    }
    return { ok: false, error: 'يمكنك اختيار قهوة أو بس' };
  }

  // --- 11. HOKM2_SUIT (R2 Hokm2 buyer names one of the 3 non-floor suits, or To Sun if undoubled) ---
  if (bp === 'hokm2_suit') {
    if (seat !== round.hokmBidderSeat) {
      return { ok: false, error: 'فقط مشتري الحكم الثاني يحدد نوع الحكم' };
    }
    const norm =
      action === 'hokm2' ? 'name_suit' : action === 'sun' ? 'to_sun' : action;

    if (norm === 'to_sun') {
      if (round.doubleLevel !== 1) {
        return { ok: false, error: 'لا يمكن قلبها صن بعد تدبيل الحكم' };
      }
      round.bids.push({ seat, round: 2, action: 'to_sun' });
      addCallout(state, seat, 'يقلب صن!', 'bid');
      // Buyer ToSun settles directly (no Qablak window) .
      settleSunOrAshkal(state, seat, false);
      return { ok: true };
    }

    if (norm === 'name_suit') {
      return settleHokm2Suit(state, seat, chosenSuit);
    }

    return { ok: false, error: 'اختر نوع الحكم الثاني من الألوان الثلاثة الأخرى' };
  }

  // --- 12. SUN_DOUBLE (single ×2 double for defenders only under >=100/<100 condition)
  //     and HOKM2_DOUBLE (after the suit of a Hokm2 is named: the whole ladder follows) ---
  if (bp === 'sun_double' || bp === 'hokm2_double') {
    if (round.buyerTeam !== null && teamOf(seat) === round.buyerTeam) {
      return { ok: false, error: 'التدبيل للفريق الخصم فقط' };
    }
    if (action === 'double') {
      round.doubleLevel = 2;
      round.doublerSeat = seat;
      round.bids.push({ seat, round: round.biddingRound, action: 'double' });
      addCallout(state, seat, 'دبل!', 'double');
      if (bp === 'hokm2_double') {
        round.doubleTurnSeat = seat;
        round.turnSeat = seat;
        round.awaitingOpenClosedChoice = true;
        round.biddingPhase = 'double_open_choice';
        return { ok: true };
      }
      dealRemainingCardsAndEnterPlay(state);
      return { ok: true };
    }
    if (action === 'pass' || action === 'wala') {
      round.bids.push({ seat, round: round.biddingRound, action: 'pass' });
      addCallout(state, seat, 'بس', 'bid');
      round.doublePassedSeats.push(seat);
      const otherDefender = partnerOf(seat);
      if (!round.doublePassedSeats.includes(otherDefender)) {
        round.doubleTurnSeat = otherDefender;
        round.turnSeat = otherDefender;
      } else {
        dealRemainingCardsAndEnterPlay(state);
      }
      return { ok: true };
    }
    return { ok: false, error: 'يمكنك فقط اختيار دبل أو بس' };
  }

  return { ok: false, error: 'حالة مشترى غير معروفة' };
}

const DOUBLE_COMPATIBLE_PHASES: ReadonlySet<BiddingPhase> = new Set([
  'hokm_ask',
  'qablak',
  'double_open_choice',
  'triple',
  'four',
  'four_open_choice',
  'qahwa',
  'hokm2_double',
  'sun_double',
]);

/**
 * Compatibility entrypoint for `game:double` socket events & tests.
 * Routes all doubling ladder actions through the unified `placeBid` state machine so ownership,
 * open/closed choice, forced-open Triple/Qahwa, and Hokm2 deferred suit naming are always consistent.
 */
export function placeDoubleAction(
  state: MatchState,
  seat: Seat,
  action: DoubleActionType,
  openMode?: HokmOpenMode
): { ok: boolean; error?: string } {
  const round = state.round;
  if (!round || !DOUBLE_COMPATIBLE_PHASES.has(round.biddingPhase)) {
    return { ok: false, error: 'ليست مرحلة التدبيل' };
  }
  if (openMode !== undefined && openMode !== 'open' && openMode !== 'closed') {
    return { ok: false, error: 'خيار مفتوح/مقفل غير صالح' };
  }

  // Map legacy DoubleActionType names onto unified BidActionType
  if (
    round.biddingPhase === 'double_open_choice' ||
    round.biddingPhase === 'four_open_choice'
  ) {
    if (action === 'hokm_open' || action === 'hokm_close') {
      return placeBid(state, seat, action);
    }
    if (openMode) {
      return placeBid(state, seat, openMode === 'open' ? 'hokm_open' : 'hokm_close');
    }
    return { ok: false, error: 'اختر مفتوح أو مقفل' };
  }

  if (action === 'double') {
    const res = placeBid(state, seat, 'double');
    if (
      res.ok &&
      openMode &&
      state.round?.biddingPhase === 'double_open_choice'
    ) {
      return placeBid(state, seat, openMode === 'open' ? 'hokm_open' : 'hokm_close');
    }
    return res;
  }

  if (action === 'three' || action === 'triple') {
    return placeBid(state, seat, 'triple');
  }

  if (action === 'four') {
    const res = placeBid(state, seat, 'four');
    if (
      res.ok &&
      openMode &&
      state.round?.biddingPhase === 'four_open_choice'
    ) {
      return placeBid(state, seat, openMode === 'open' ? 'hokm_open' : 'hokm_close');
    }
    return res;
  }

  if (action === 'gahwa' || action === 'qahwa') {
    return placeBid(state, seat, 'qahwa');
  }

  if (action === 'hokm_open' || action === 'hokm_close') {
    return placeBid(state, seat, action);
  }

  if (action === 'pass') {
    return placeBid(state, seat, 'pass');
  }

  return { ok: false, error: 'طلب تدبيل غير صالح' };
}

/**
 * Trick-1 Project Declaration (قول المشاريع في الأكلة الأولى — بدون كشف الورق حتى الأكلة الثانية):
 * Accepts either:
 * - `counts`: `{ sira?: number; '50'?: number; '100'?: number; '400'?: number }` (player's blind selection — no hints)
 * - `projectIds`: `string[]` (legacy/bot explicit IDs)
 * - `undefined`: bots declaring their detected valid projects
 *
 * Server validates every declared count against `round.initialHands[seat]`.
 * Only real non-overlapping held projects count; 400 is ignored in Hokm
 */
export function declareProjects(
  state: MatchState,
  seat: Seat,
  input?: string[] | Partial<Record<ProjectType, number>>
): { ok: boolean; error?: string; validCount?: number } {
  const round = state.round;
  if (!round || state.phase !== 'playing' || !round.mode) {
    return { ok: false, error: 'لا يمكن إعلان المشاريع الآن' };
  }
  if (round.currentTrickIndex !== 0) {
    return { ok: false, error: 'تُعلن المشاريع في الأكلة الأولى فقط' };
  }
  if (round.currentTrick.some((p) => p.seat === seat)) {
    return { ok: false, error: 'يجب إعلان المشروع قبل لعب ورقتك الأولى' };
  }

  let validated: Project[] = [];
  const announced: ProjectCounts = createZeroProjectCounts();

  if (input === undefined) {
    // Bots declare their optimal detected hand projects
    validated = round.availableProjects[seat];
    for (const p of validated) announced[p.type] += 1;
    if (validated.length === 0) {
      return { ok: false, error: 'لا توجد مشاريع في يدك' };
    }
  } else if (Array.isArray(input)) {
    validated = round.availableProjects[seat].filter((p) => input.includes(p.id));
    for (const p of validated) announced[p.type] += 1;
    if (validated.length === 0) {
      return { ok: false, error: 'لم يتم تحديد مشاريع صالحة' };
    }
  } else {
    // Player-selected blind counts (no hints)
    announced['400'] =
      round.mode === 'sun' ? Math.min(1, Math.max(0, Math.floor(input['400'] ?? 0))) : 0;
    announced['100'] = Math.min(2, Math.max(0, Math.floor(input['100'] ?? 0)));
    announced['50'] = Math.min(2, Math.max(0, Math.floor(input['50'] ?? 0)));
    announced.sira = Math.min(2, Math.max(0, Math.floor(input.sira ?? 0)));

    const totalRequested = announced['400'] + announced['100'] + announced['50'] + announced.sira;
    if (totalRequested === 0) {
      return { ok: false, error: 'لم يتم اختيار أي مشروع' };
    }
    if (totalRequested > 2) {
      return { ok: false, error: 'الحد الأقصى للمشاريع في اليد هو مشروعان فقط' };
    }

    const handSnapshot =
      round.initialHands[seat].length > 0 ? round.initialHands[seat] : round.hands[seat];
    validated = matchDeclaredCountsToHand(handSnapshot, round.mode, seat, announced);
  }

  // Opponents see these counts, so a project the player doesn't have is left out
  const counts = { sira: 0, '50': 0, '100': 0, '400': 0 };
  for (const p of validated) counts[p.type] += 1;
  round.announcedProjectCounts[seat] = counts;
  round.declaredProjects[seat] = validated;

  // Call out only valid declared project names on Trick 1 (no cards shown until Trick 2)
  if (validated.length > 0) {
    const label = validated.map((p) => PROJECT_LABELS_AR[p.type]).join(' + ');
    addCallout(state, seat, `${label}!`, 'project');
  }
  return { ok: true, validCount: validated.length };
}

function finalizeRound(state: MatchState, forcedOutcome?: 'sawa'): void {
  const round = state.round!;
  const mode = round.mode!;
  const buyerSeat = round.buyerSeat!;
  const buyerTeam = round.buyerTeam!;

  let abnatUs = 0;
  let abnatThem = 0;
  let tricksWonUs = 0;
  let tricksWonThem = 0;

  for (const t of round.completedTricks) {
    if (teamOf(t.winnerSeat) === 'us') {
      abnatUs += t.abnat;
      tricksWonUs++;
    } else {
      abnatThem += t.abnat;
      tricksWonThem++;
    }
  }

  const allDeclared = [
    ...round.declaredProjects[0],
    ...round.declaredProjects[1],
    ...round.declaredProjects[2],
    ...round.declaredProjects[3],
  ];

  const balootTeam: Team | null =
    round.balootHolderSeat !== null && round.balootDeclaredCount >= 2
      ? teamOf(round.balootHolderSeat)
      : null;

  const lastTrickWinner = round.completedTricks[7]?.winnerSeat;
  const ardTeam: Team | null =
    lastTrickWinner !== undefined ? teamOf(lastTrickWinner) : null;

  const summary = computeRoundSummary({
    roundNumber: round.roundNumber,
    mode,
    trumpSuit: round.trumpSuit,
    buyerSeat,
    buyerTeam,
    doublerTeam: round.doublerSeat !== null ? teamOf(round.doublerSeat) : null,
    doubleLevel: round.doubleLevel,
    hokmOpenMode: round.hokmOpenMode,
    abnatUs,
    abnatThem,
    ardTeam,
    tricksWonUs,
    tricksWonThem,
    winningProjectsTeam: round.winningProjectsTeam,
    winningProjects: round.winningProjects,
    allDeclaredProjects: allDeclared,
    balootTeam,
    scoreUsBefore: state.scoreUs,
    scoreThemBefore: state.scoreThem,
    targetScore: state.settings.targetScore,
    forcedOutcome,
  });

  round.summary = summary;
  round.pendingSawa = null;
  state.scoreUs = summary.totalUsAfter;
  state.scoreThem = summary.totalThemAfter;
  state.history.push(summary);
  state.phase = 'round_over';

  if (summary.outcome === 'kaboot') {
    addCallout(state, round.completedTricks[7]?.winnerSeat ?? 0, 'كبّوت!', 'kaboot');
  }
}

/**
 * Play a card from `seat`'s hand.
 * - In `guided` (محدود) mode: illegal cards are rejected; Auto-Ekka announces "إكة!" automatically on master non-trump leads below the Ace in Hokm.
 * - In `qayd` (حر) mode: illegal cards are allowed and silently logged in `round.violations`; manual `declareEkka` logs `WRONG_EKKA` if not truly highest remaining
 * - Baloot (K+Q of trump): silent on 1st card, calls "بلوت!" once when both cards are placed
 * - Trick 2: Winning project holders place/reveal their winning projects when they play their Trick-2 card
 */
export function playCard(
  state: MatchState,
  seat: Seat,
  cardId: string,
  options?: { declareEkka?: boolean; deferLastTrickFinalize?: boolean }
): { ok: boolean; error?: string; trickCompleted?: boolean; isLastTrick?: boolean } {
  const round = state.round;
  if (!round || state.phase !== 'playing' || !round.mode) {
    return { ok: false, error: 'ليست مرحلة اللعب' };
  }
  if (round.awaitingLastTrickFinalize) {
    return { ok: false, error: 'انتظر لمّ الأكلة الأخيرة' };
  }
  if (seat !== round.turnSeat) {
    return { ok: false, error: 'ليس دورك للعب' };
  }

  const hand = round.hands[seat];
  const cardIdx = hand.findIndex((c) => c.id === cardId);
  if (cardIdx === -1) {
    return { ok: false, error: 'الورقة غير موجودة في يدك' };
  }
  const card = hand[cardIdx];

  const legality = evaluateCardPlay(
    hand,
    card,
    seat,
    round.currentTrick,
    round.mode,
    round.trumpSuit,
    round.hokmOpenMode
  );

  if (!legality.isLegal) {
    if (state.settings.ruleMode === 'guided') {
      return { ok: false, error: legality.reasonAr ?? 'حركة غير قانونية' };
    }
    // Free / Qayd mode: silently log violation for future Qayd accusation
    round.violations.push({
      id: `v-${round.currentTrickIndex}-${seat}-${Date.now()}`,
      trickIndex: round.currentTrickIndex,
      offenderSeat: seat,
      playedCard: card,
      type: legality.violationType ?? 'NO_FOLLOW_SUIT',
      requiredCards: legality.requiredCards ?? [],
      reasonAr: legality.reasonAr ?? 'مخالفة في اللعب',
    });
  }

  // Handle Ekka (إكة) on non-trump lead in Hokm:
  // - Guided mode: Auto-Ekka (`IsEkkaToBeDeclared`) is always on; announces "إكة!" on true live master non-trump leads.
  // - A non-trump Ace is the Ekka already: neither mode announces it.
  // - Free mode:
  //   - Manual `declareEkka` only: announces "إكة!", and logs `WRONG_EKKA` if not truly highest remaining.
  //   - Neither mode ever connects to AFK/autoplay/bot takeover.
  let declaredEkka = false;
  if (round.mode === 'hokm' && round.currentTrick.length === 0 && !isPlainAce(card, round.trumpSuit)) {
    if (state.settings.ruleMode === 'guided') {
      if (card.suit !== round.trumpSuit && getHigherUnplayedNonTrumpCards(card, round).length === 0) {
        declaredEkka = true;
        addCallout(state, seat, 'إكة!', 'ekka');
      }
    } else if (options?.declareEkka) {
      declaredEkka = true;
      addCallout(state, seat, 'إكة!', 'ekka');
      const higherUnplayed =
        card.suit === round.trumpSuit
          ? []
          : getHigherUnplayedNonTrumpCards(card, round);
      if (card.suit === round.trumpSuit || higherUnplayed.length > 0) {
        round.violations.push({
          id: `v-ekka-${round.currentTrickIndex}-${seat}-${Date.now()}`,
          trickIndex: round.currentTrickIndex,
          offenderSeat: seat,
          playedCard: card,
          type: 'WRONG_EKKA',
          requiredCards: higherUnplayed,
          reasonAr: 'إكة خاطئة — توجد ورقة أعلى في نفس اللون لم تُلعب بعد',
        });
      }
    }
  }

  // Remove card and play it onto table
  hand.splice(cardIdx, 1);
  round.currentTrick.push({ seat, card, declaredEkka });

  // Baloot (K+Q of trump): called once only when both K and Q have been placed
  if (round.mode === 'hokm' && round.trumpSuit && card.suit === round.trumpSuit) {
    if (
      round.balootHolderSeat === seat &&
      (card.rank === 'K' || card.rank === 'Q')
    ) {
      round.balootDeclaredCount++;
      if (round.balootDeclaredCount === 2) {
        addCallout(state, seat, 'بلوت!', 'baloot');
      }
    }
  }

  // Trick 2 Project Placement (وضع المشاريع على الطاولة في الأكلة الثانية للفريق الفائز فقط!)
  if (
    round.currentTrickIndex === 1 &&
    round.projectsResolved &&
    round.winningProjectsTeam === teamOf(seat) &&
    !round.placedProjectSeats.includes(seat)
  ) {
    const seatWinningProjs = round.winningProjects.filter((p) => p.seat === seat);
    if (seatWinningProjs.length > 0) {
      round.placedProjectSeats.push(seat);
      // If opposing team also declared a project on Trick 1 of the same highest tier, announce "أكبر!"
      const oppSeats: Seat[] = ([0, 1, 2, 3] as Seat[]).filter(
        (s) => teamOf(s) !== teamOf(seat)
      );
      const oppDeclared = oppSeats.flatMap((s) => round.declaredProjects[s]);
      const myMaxAbnat = Math.max(...seatWinningProjs.map((p) => p.abnat));
      const oppHadSameTier = oppDeclared.some((p) => p.abnat === myMaxAbnat);
      if (oppHadSameTier) {
        addCallout(state, seat, 'أكبر!', 'project');
      }
    }
  }

  if (round.currentTrick.length < 4) {
    round.turnSeat = nextSeat(seat);
    return { ok: true, trickCompleted: false };
  }

  // Complete trick
  const winner = getCurrentTrickWinner(round.currentTrick, round.mode, round.trumpSuit)!;
  const isLastTrick = round.currentTrickIndex === 7;
  const abnat = computeTrickAbnat(round.currentTrick, round.mode, round.trumpSuit, isLastTrick);

  const completed = {
    index: round.currentTrickIndex,
    leadSeat: round.currentTrickLead,
    plays: [...round.currentTrick],
    winnerSeat: winner.seat,
    abnat,
  };
  round.completedTricks.push(completed);
  round.lastCompletedTrick = completed;
  round.currentTrick = [];

  // End of Trick 1: Compare all declared projects across the 4 seats to decide who gets to place on Trick 2
  if (round.currentTrickIndex === 0 && !round.projectsResolved) {
    const resolved = resolveDeclaredProjects(round.declaredProjects, round.dealerSeat);
    round.winningProjectsTeam = resolved.winningTeam;
    round.winningProjects = resolved.winningProjects;
    round.projectsResolved = true;
  }

  if (isLastTrick) {
    if (options?.deferLastTrickFinalize) {
      round.awaitingLastTrickFinalize = true;
    } else {
      finalizeRound(state);
    }
  } else {
    round.currentTrickIndex++;
    round.currentTrickLead = winner.seat;
    round.turnSeat = winner.seat;
  }

  return { ok: true, trickCompleted: true, isLastTrick };
}

/**
 * Completes the round after the 5-second (or all-player-tap) last-trick hold.
 */
export function finalizePendingLastTrick(state: MatchState): { ok: boolean } {
  const round = state.round;
  if (!round || state.phase !== 'playing' || !round.awaitingLastTrickFinalize) {
    return { ok: false };
  }
  round.awaitingLastTrickFinalize = false;
  finalizeRound(state);
  return { ok: true };
}

function sweepAndFinalizeSawa(state: MatchState, seat: Seat): void {
  const round = state.round!;
  // Resolve projects if claiming Sawa on Trick 1
  if (round.currentTrickIndex === 0 && !round.projectsResolved) {
    const resolved = resolveDeclaredProjects(round.declaredProjects, round.dealerSeat);
    round.winningProjectsTeam = resolved.winningTeam;
    round.winningProjects = resolved.winningProjects;
    round.projectsResolved = true;
  }

  // Preserve Baloot (K+Q of trump) if held in remaining cards swept by Sawa
  if (round.balootHolderSeat !== null && round.mode === 'hokm' && round.trumpSuit) {
    const holderCards = round.hands[round.balootHolderSeat];
    const remainingKQ = holderCards.filter(
      (c) => c.suit === round.trumpSuit && (c.rank === 'K' || c.rank === 'Q')
    ).length;
    if (remainingKQ > 0) {
      const before = round.balootDeclaredCount;
      round.balootDeclaredCount = Math.min(2, round.balootDeclaredCount + remainingKQ);
      if (before < 2 && round.balootDeclaredCount === 2) {
        addCallout(state, round.balootHolderSeat, 'بلوت!', 'baloot');
      }
    }
  }

  const remainingCount = round.hands[seat].length;
  for (let t = 0; t < remainingCount; t++) {
    const trickIdx = round.currentTrickIndex + t;
    const isLast = trickIdx === 7;
    const plays = ([0, 1, 2, 3] as Seat[]).map((s) => ({
      seat: s,
      card: round.hands[s].pop()!,
    }));
    const abnat = computeTrickAbnat(plays, round.mode!, round.trumpSuit, isLast);
    const completed = {
      index: trickIdx,
      leadSeat: seat,
      plays,
      winnerSeat: seat,
      abnat,
    };
    round.completedTricks.push(completed);
    round.lastCompletedTrick = completed;
  }

  finalizeRound(state, 'sawa');
}

/**
 * Claim Sawa (سوا):
 * - In Limited (`guided`) mode: 4 cards at most, requires guarantee (`canClaimSawa === true`) and finishes immediately.
 * - In Free (`qayd`) mode: player may call Sawa on lead with any number of cards without hints
 *   All 4 hands are revealed (`sawa_pending`) so opponents can Accept or Qayd (`سوا خطأ`)
 */
export function claimSawa(
  state: MatchState,
  seat: Seat
): { ok: boolean; error?: string; pending?: boolean } {
  const round = state.round;
  if (!round || state.phase !== 'playing' || !round.mode) {
    return { ok: false, error: 'لا يمكن طلب سوا الآن' };
  }
  if (round.turnSeat !== seat || round.currentTrick.length !== 0) {
    return { ok: false, error: 'يمكن طلب سوا فقط عند بدء الأكلة في دورك' };
  }
  if (round.hands[seat].length < 1) {
    return { ok: false, error: 'لا توجد أوراق متبقية لطلب سوا' };
  }

  if (state.settings.ruleMode === 'guided') {
    if (round.hands[seat].length > GUIDED_SAWA_MAX_CARDS) {
      return { ok: false, error: SAWA_MAX_CARDS_ERROR_AR };
    }
    if (!canClaimSawa(round, seat)) {
      return { ok: false, error: 'أوراقك المتبقية ليست مضمونة للفوز بكل الأكلات' };
    }
    addCallout(state, seat, 'سوا!', 'sawa');
    sweepAndFinalizeSawa(state, seat);
    return { ok: true, pending: false };
  }

  // Projects are declared with the first card. A Sawa on the first lead leaves no such card, so they count unasked
  if (round.currentTrickIndex === 0) {
    for (const s of [0, 1, 2, 3] as Seat[]) {
      if (round.declaredProjects[s].length === 0) round.declaredProjects[s] = round.availableProjects[s];
    }
  }

  // Free / Qayd mode: reveal all 4 hands and open opponent Sawa challenge window (`سوا خطأ`)
  const now = Date.now();
  round.pendingSawa = {
    seat,
    calledAt: now,
    deadlineAt: now + SAWA_CHALLENGE_TIMEOUT_MS,
  };
  state.phase = 'sawa_pending';
  addCallout(state, seat, 'سوا!', 'sawa');
  return { ok: true, pending: true };
}

/**
 * Accepts a pending Sawa in Free mode (either opponent clicks Accept or 8s window expires without `سوا خطأ`).
 */
export function acceptPendingSawa(state: MatchState): { ok: boolean; error?: string } {
  const round = state.round;
  if (!round || state.phase !== 'sawa_pending' || !round.pendingSawa) {
    return { ok: false, error: 'لا يوجد طلب سوا معلق' };
  }
  const caller = round.pendingSawa.seat;
  round.pendingSawa = null;
  sweepAndFinalizeSawa(state, caller);
  return { ok: true };
}

/**
 * Advances from `round_over` to either `match_over` (if a team reached 152+) or the next round.
 */
export function proceedAfterRound(
  state: MatchState,
  rng: () => number = secureRandom
): { ok: boolean; matchEnded: boolean } {
  if (state.phase !== 'round_over') {
    return { ok: false, matchEnded: false };
  }

  const target = state.settings.targetScore;
  if (state.scoreUs >= target || state.scoreThem >= target) {
    if (state.scoreUs !== state.scoreThem) {
      state.winnerTeam = state.scoreUs > state.scoreThem ? 'us' : 'them';
      state.phase = 'match_over';
      return { ok: true, matchEnded: true };
    }
  }

  startRound(state, undefined, rng);
  return { ok: true, matchEnded: false };
}

/** What the table may know about a player. The account id stays on the server. */
function publicPlayer(p: SeatPlayer): SeatPlayer {
  return {
    seat: p.seat,
    id: `seat-${p.seat}`,
    name: p.name,
    avatarUrl: p.avatarUrl,
    voiceActor: p.voiceActor,
    isBot: p.isBot,
    level: p.level,
    connected: p.connected,
    open: p.open,
  };
}

/**
 * Creates a safe, sanitized per-player view:
 * - Never leaks other players' hidden hands during normal play
 * - Never leaks unannounced projects (no project hints)
 * - Never leaks server violation ledger
 * - Reveals the caller's hand in `kasho`, and all 4 hands only in `sawa_pending`, `qayd_review`, `qayd_verdict`, `round_over`, `match_over`
 */
export function createClientView(state: MatchState, viewerSeat: Seat): ClientMatchView {
  let roundView: ClientRoundView | null = null;
  if (state.round) {
    const r = state.round;
    const revealHands =
      state.phase === 'sawa_pending' ||
      state.phase === 'qayd_review' ||
      state.phase === 'qayd_verdict' ||
      state.phase === 'round_over' ||
      state.phase === 'match_over';

    const revealedHands: Partial<Record<Seat, Card[]>> = {};
    if (revealHands) {
      for (const s of [0, 1, 2, 3] as Seat[]) {
        revealedHands[s] = [...r.hands[s]];
      }
    } else if (state.phase === 'kasho' && r.kashoSeat !== null) {
      revealedHands[r.kashoSeat] = [...r.hands[r.kashoSeat]];
    }

    let legalCardIds: string[] = [];
    if (
      state.settings.ruleMode === 'guided' &&
      state.phase === 'playing' &&
      r.mode &&
      r.turnSeat === viewerSeat
    ) {
      const { legalCards } = getLegalCards(
        r.hands[viewerSeat],
        viewerSeat,
        r.currentTrick,
        r.mode,
        r.trumpSuit,
        r.hokmOpenMode
      );
      legalCardIds = legalCards.map((c) => c.id);
    }

    // Sawa availability:
    // - Guided (محدود): only when guaranteed, and never with more than 4 cards
    //   (message: "عذراً.. لا يمكنك طلب السوا بأكثر من 4 أوراق.")
    // - Free (حر): any time on lead (no hint whether it wins)
    const isOnLead =
      state.phase === 'playing' &&
      !r.awaitingLastTrickFinalize &&
      r.mode !== null &&
      r.turnSeat === viewerSeat &&
      r.currentTrick.length === 0;

    const canClaimSawaNow =
      isOnLead &&
      r.hands[viewerSeat].length >= 1 &&
      (state.settings.ruleMode === 'qayd' ||
        (r.hands[viewerSeat].length <= GUIDED_SAWA_MAX_CARDS && canClaimSawa(r, viewerSeat)));

    const canDeclareEkkaNow =
      state.settings.ruleMode === 'qayd' &&
      isOnLead &&
      r.mode === 'hokm' &&
      r.hands[viewerSeat].some((c) => !isPlainAce(c, r.trumpSuit));

    // Only expose winning project cards for seats that have actually placed them on Trick 2+
    const placedProjectsBySeat: Partial<Record<Seat, Project[]>> = {};
    if (r.projectsResolved && r.placedProjectSeats.length > 0 && r.currentTrickIndex <= 2) {
      for (const s of r.placedProjectSeats) {
        const projs = r.winningProjects.filter((p) => p.seat === s);
        if (projs.length > 0) placedProjectsBySeat[s] = projs;
      }
    }

    // Other seats' project cards stay hidden until placed on the table, and the Baloot holder
    // stays hidden until "بلوت!" is called.
    const seatProjects = (s: Seat): Project[] =>
      s === viewerSeat || r.placedProjectSeats.includes(s) ? r.declaredProjects[s] : [];
    const balootPublic = r.balootHolderSeat === viewerSeat || r.balootDeclaredCount >= 2;

    // A كاشو that calls itself is no question to the player
    const allowedBidding = isKashoForced(state, viewerSeat) ? { actions: [], suits: [] } : getAllowedBidActions(state, viewerSeat);

    // Every field is listed on purpose: a new one stays on the server until someone adds it here.
    roundView = {
      roundNumber: r.roundNumber,
      dealNumber: r.dealNumber,
      dealerSeat: r.dealerSeat,
      floorCard: r.floorCard,
      biddingPhase: r.biddingPhase,
      biddingRound: r.biddingRound,
      r1FreshCount: r.r1FreshCount,
      r2FreshCount: r.r2FreshCount,
      turnSeat: r.turnSeat,
      bids: r.bids,
      kashoSeat: r.kashoSeat,
      hokmBidderSeat: r.hokmBidderSeat,
      hokmAskQueue: r.hokmAskQueue,
      hokm2Pending: r.hokm2Pending,
      qablakPending: r.qablakPending,
      tentativeHokmSeat: r.tentativeHokmSeat,
      tentativeHokmSuit: r.tentativeHokmSuit,
      mode: r.mode,
      trumpSuit: r.trumpSuit,
      buyerSeat: r.buyerSeat,
      buyerTeam: r.buyerTeam,
      ashkalUsed: r.ashkalUsed,
      doubleLevel: r.doubleLevel,
      hokmOpenMode: r.hokmOpenMode,
      doublerSeat: r.doublerSeat,
      doubleTurnSeat: r.doubleTurnSeat,
      doublePassedSeats: r.doublePassedSeats,
      awaitingOpenClosedChoice: r.awaitingOpenClosedChoice,
      announcedProjectCounts: r.announcedProjectCounts,
      projectsResolved: r.projectsResolved,
      winningProjectsTeam: r.winningProjectsTeam,
      placedProjectSeats: r.placedProjectSeats,
      currentTrickIndex: r.currentTrickIndex,
      currentTrickLead: r.currentTrickLead,
      currentTrick: r.currentTrick,
      completedTricks: r.completedTricks,
      lastCompletedTrick: r.lastCompletedTrick,
      awaitingLastTrickFinalize: r.awaitingLastTrickFinalize,
      pendingSawa: r.pendingSawa,
      qaydSession: r.qaydSession,
      qaydResult: r.qaydResult,
      summary: r.summary,
      declaredProjects: {
        0: seatProjects(0),
        1: seatProjects(1),
        2: seatProjects(2),
        3: seatProjects(3),
      },
      winningProjects: r.winningProjects.filter(
        (p) => p.seat === viewerSeat || r.placedProjectSeats.includes(p.seat)
      ),
      balootHolderSeat: balootPublic ? r.balootHolderSeat : null,
      balootDeclaredCount: balootPublic ? r.balootDeclaredCount : 0,
      myHand: [...r.hands[viewerSeat]],
      handCounts: {
        0: r.hands[0].length,
        1: r.hands[1].length,
        2: r.hands[2].length,
        3: r.hands[3].length,
      },
      revealedHands,
      placedProjectsBySeat,
      allowedBidding,
      canClaimSawaNow,
      canDeclareEkkaNow,
      legalCardIds,
    };
  }

  return {
    roomId: state.roomId,
    phase: state.phase,
    settings: state.settings,
    players: {
      0: publicPlayer(state.players[0]),
      1: publicPlayer(state.players[1]),
      2: publicPlayer(state.players[2]),
      3: publicPlayer(state.players[3]),
    },
    scoreUs: state.scoreUs,
    scoreThem: state.scoreThem,
    winnerTeam: state.winnerTeam,
    history: state.history,
    callouts: state.callouts,
    viewerSeat,
    round: roundView,
  };
}
