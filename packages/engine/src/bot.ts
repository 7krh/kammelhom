import {
  HOKM_TRUMP_ABNAT,
  HOKM_TRUMP_STRENGTH,
  RANKS,
  SUITS,
  SUN_ABNAT,
  SUN_STRENGTH,
  compareCardInTrick,
  getCardAbnat,
  getCardPowerInSuit,
} from './deck.js';
import { bestCard, contractValue } from './botSearch.js';
import { canBidAshkal, canCallKasho, isKashoForced } from './match.js';
import { detectProjects } from './projects.js';
import { canClaimSawa } from './sawa.js';
import { getCurrentTrickWinner, getLegalCards } from './tricks.js';
import {
  BidActionType,
  BotLevel,
  BotStyle,
  Card,
  DoubleActionType,
  GameMode,
  HokmOpenMode,
  MatchState,
  QaydClaim,
  Seat,
  Suit,
  partnerOf,
  teamOf,
} from './types.js';

interface Skill {
  /** How much of the cards gone by is remembered. The last trick always is. */
  memory: number;
  /** How often any legal card is played without a thought. */
  slip: number;
  /** How far off the judgement of a hand can be. */
  misjudge: number;
  /** How often a cheat that has come to light, or a wrong Sawa, is noticed. */
  qayd: number;
  /** Most cards left for a Sawa. */
  sawa: number;
  /** How often a project is remembered in time. */
  projects: number;
  ekka: boolean;
  /** Deals thought through for a card, and for a bid. */
  worlds: number;
  bidWorlds: number;
}

/** The stand-in for an absent player: never forgets, never misses a cheat, does not think ahead. */
const STAND_IN: Skill = { memory: 1, slip: 0, misjudge: 0, qayd: 1, sawa: 4, projects: 1, ekka: true, worlds: 0, bidWorlds: 0 };

const SKILLS: Record<BotLevel, Skill> = {
  1: { memory: 0.2, slip: 0.25, misjudge: 9, qayd: 0, sawa: 0, projects: 0.6, ekka: false, worlds: 0, bidWorlds: 0 },
  2: { memory: 0.5, slip: 0.1, misjudge: 5, qayd: 0.15, sawa: 2, projects: 0.85, ekka: false, worlds: 0, bidWorlds: 0 },
  3: { memory: 0.85, slip: 0.03, misjudge: 2, qayd: 0.5, sawa: 4, projects: 1, ekka: true, worlds: 0, bidWorlds: 0 },
  4: { memory: 1, slip: 0, misjudge: 1, qayd: 0.85, sawa: 4, projects: 1, ekka: true, worlds: 10, bidWorlds: 0 },
  5: { memory: 1, slip: 0, misjudge: 0, qayd: 1, sawa: 4, projects: 1, ekka: true, worlds: 100, bidWorlds: 60 },
};

/** How much better or worse than it is a hand looks to them. */
const LEAN: Record<BotStyle, number> = { calm: -2.5, balanced: 0, bold: 2.5 };

export interface BotMind {
  level: BotLevel;
  style: BotStyle;
}

/** What a buy has to bring on average, in points, to be better than waiting. */
const WORTH_IT = { first: 1, second: 0, last: -3, overHokm: 0 };

/** The buying itself, thought through deal by deal. Null: this is no such question. */
function bidAhead(state: MatchState, seat: Seat, worlds: number, lean: number, rng: () => number): BotDecision | null {
  const round = state.round!;
  const floor = round.floorCard;
  if (!floor) return null;
  const value = (mode: GameMode, suit: Suit | null = null) => contractValue(round, seat, seat, mode, suit, worlds, rng);
  const ashkal = () => contractValue(round, seat, partnerOf(seat), 'sun', null, worlds, rng, partnerOf(seat));
  const bestOther = () =>
    SUITS.filter((s) => s !== floor.suit)
      .map((suit) => ({ suit, worth: value('hokm', suit) }))
      .reduce((a, b) => (b.worth > a.worth ? b : a));
  const choose = (bar: number, choices: [BidActionType, number][], otherwise: BidActionType): BotDecision => {
    const [action, worth] = choices.reduce((a, b) => (b[1] > a[1] ? b : a));
    return { kind: 'bid', action: worth + lean / 2 >= bar ? action : otherwise };
  };

  switch (round.biddingPhase) {
    case 'r1_fresh':
    case 'r2_fresh': {
      const isFirst = round.biddingPhase === 'r1_fresh';
      const choices: [BidActionType, number][] = [
        ['sun', value('sun')],
        isFirst ? ['hokm', value('hokm', floor.suit)] : ['hokm2', bestOther().worth],
      ];
      if (canBidAshkal(state, seat)) choices.push(['ashkal', ashkal()]);
      const bar = isFirst ? WORTH_IT.first : round.r2FreshCount === 3 ? WORTH_IT.last : WORTH_IT.second;
      return choose(bar, choices, isFirst ? 'pass' : 'wala');
    }
    case 'hokm_ask': {
      const isPartners = round.hokmBidderSeat !== null && teamOf(round.hokmBidderSeat) === teamOf(seat);
      const worth = value('sun');
      if (worth + lean / 2 >= WORTH_IT.overHokm + (isPartners ? 6 : 0)) return { kind: 'bid', action: 'sun' };
      return isPartners ? { kind: 'bid', action: 'pass' } : null;
    }
    case 'hokm_confirm':
      return { kind: 'bid', action: value('sun') > value('hokm', floor.suit) + 2 ? 'to_sun' : 'confirm_hokm' };
    case 'hokm2_suit': {
      const best = bestOther();
      if (round.doubleLevel === 1 && value('sun') > best.worth + 2) return { kind: 'bid', action: 'to_sun' };
      return { kind: 'bid', action: 'name_suit', suit: best.suit };
    }
    default:
      return null;
  }
}

/** From 0 to 1, and the same every time it is asked: somebody who missed a cheat does not see it a moment later. */
function fate(state: MatchState, seat: Seat, about: string): number {
  let h = 2166136261;
  for (const ch of `${state.roomId} ${state.round?.dealNumber} ${seat} ${about}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export type BotDecision =
  | { kind: 'cut'; cutIndex: number }
  | { kind: 'bid'; action: BidActionType; suit?: Suit }
  | { kind: 'double'; action: DoubleActionType; openMode?: HokmOpenMode }
  | { kind: 'declare_projects' }
  | { kind: 'sawa' }
  | { kind: 'play'; cardId: string; declareEkka?: boolean }
  | { kind: 'qayd'; claim: QaydClaim }
  | { kind: 'qayd_ekka' }
  | { kind: 'qayd_sawa' }
  | { kind: 'accept_sawa' }
  | { kind: 'none' };

/**
 * Strategic Sun hand evaluator (real Baloot trick-winning power, not inflated raw points).
 * A disciplined bot needs ~31+ to buy Sun in R1 and ~27+ in R2.
 */
function evaluateSunHand(cards: Card[], seat: Seat): number {
  let score = 0;
  let aceCount = 0;

  for (const suit of SUITS) {
    const suited = cards.filter((c) => c.suit === suit);
    if (suited.length === 0) continue;

    const hasA = suited.some((c) => c.rank === 'A');
    const has10 = suited.some((c) => c.rank === '10');
    const hasK = suited.some((c) => c.rank === 'K');
    const hasQ = suited.some((c) => c.rank === 'Q');

    if (hasA) {
      aceCount++;
      score += 10.5;
    }

    // Protected 10 is huge; bare unprotected 10 is risky
    if (has10) {
      if (hasA) score += 8.5;
      else if (suited.length >= 3) score += 5;
      else if (suited.length === 2) score += 2.5;
      else score += 0.5; // bare 10 easily caught by Ace
    }

    if (hasK) {
      if (hasA && has10) score += 5;
      else if (hasA || has10) score += 2.5;
      else if (suited.length >= 3) score += 1.5;
    }

    if (hasQ && (hasA || hasK)) {
      score += 1.2;
    }

    // Long running suit potential
    if (suited.length >= 4 && (hasA || has10)) {
      score += 4.5;
    }
  }

  if (aceCount >= 3) score += 6;
  else if (aceCount === 0) score -= 8; // buying Sun with 0 Aces is usually suicide

  // Real project bonuses
  const projs = detectProjects(cards, 'sun', seat);
  for (const p of projs) {
    if (p.type === '400') score += 32;
    else if (p.type === '100') score += 15;
    else if (p.type === '50') score += 8;
    else if (p.type === 'sira') score += 3.5;
  }

  return score;
}

/**
 * Strategic Hokm hand evaluator.
 * Demands genuine trump control (J/9 + length + side Aces); penalizes short weak trumps.
 */
function evaluateHokmHand(cards: Card[], suit: Suit, seat: Seat): number {
  let score = 0;
  const trumps = cards.filter((c) => c.suit === suit);
  const hasJ = trumps.some((c) => c.rank === 'J');
  const has9 = trumps.some((c) => c.rank === '9');
  const hasA = trumps.some((c) => c.rank === 'A');
  const has10 = trumps.some((c) => c.rank === '10');
  const hasK = trumps.some((c) => c.rank === 'K');
  const hasQ = trumps.some((c) => c.rank === 'Q');

  if (hasJ) score += 14;
  if (has9) score += 10;
  if (hasA) score += 5;
  if (has10) score += 4;
  if (hasK) score += 2.5;
  if (hasQ) score += 2;
  // Low trumps still add trump length
  const lowTrumps = trumps.filter((c) => c.rank === '7' || c.rank === '8').length;
  score += lowTrumps * 1.5;

  // Classic J + 9 ("ولد وتسعة") synergy
  if (hasJ && has9) score += 6;
  // Baloot (K + Q of trump) guaranteed +20 Abnat
  if (hasK && hasQ) score += 4;

  // Trump length is critical in Hokm
  if (trumps.length >= 4) score += 10;
  else if (trumps.length === 3) score += 5;
  else if (trumps.length === 2) {
    if (!hasJ && !has9) score -= 12; // never buy Hokm on 2 weak trumps
    else score -= 3;
  } else {
    score -= 18; // 0 or 1 trump -> pass
  }

  // Side suit Aces & cutting voids (if we have 3+ trumps)
  for (const s of SUITS) {
    if (s === suit) continue;
    const suited = cards.filter((c) => c.suit === s);
    if (suited.length === 0 && trumps.length >= 3) {
      score += 3.5; // void ready to cut
    } else {
      if (suited.some((c) => c.rank === 'A')) score += 6;
      if (suited.some((c) => c.rank === 'A') && suited.some((c) => c.rank === '10')) {
        score += 4;
      }
    }
  }

  // Projects in Hokm
  const projs = detectProjects(cards, 'hokm', seat);
  for (const p of projs) {
    if (p.type === '100') score += 11;
    else if (p.type === '50') score += 6;
    else if (p.type === 'sira') score += 2.5;
  }

  return score;
}

/**
 * Collects all publicly played card IDs so the bot can accurately count masters & remaining trumps.
 */
function getPlayedCardIds(state: MatchState, seat: Seat, memory = 1): Set<string> {
  const played = new Set<string>();
  const round = state.round;
  if (!round) return played;
  for (const ct of round.completedTricks) {
    const isFresh = ct === round.completedTricks.at(-1);
    for (const p of ct.plays) {
      if (isFresh || memory === 1 || fate(state, seat, p.card.id) < memory) played.add(p.card.id);
    }
  }
  for (const p of round.currentTrick) {
    played.add(p.card.id);
  }
  return played;
}

/**
 * Returns true if every higher card in `card.suit` has already been played (making `card` the live master / السايدة).
 */
function isLiveMaster(
  card: Card,
  playedIds: Set<string>,
  mode: GameMode,
  trumpSuit: Suit | null
): boolean {
  const isTrump = mode === 'hokm' && trumpSuit === card.suit;
  const table = isTrump ? HOKM_TRUMP_STRENGTH : SUN_STRENGTH;
  const myStrength = table[card.rank];

  for (const r of RANKS) {
    if (table[r] > myStrength) {
      const id = `${r}-${card.suit}`;
      if (!playedIds.has(id)) return false;
    }
  }
  return true;
}

/** Judged from the bot's own hand and the cards already played, never from other hands. */
function holdsOnlyWinners(
  hand: Card[],
  playedIds: Set<string>,
  mode: GameMode,
  trumpSuit: Suit | null
): boolean {
  const gone = new Set([...playedIds, ...hand.map((c) => c.id)]);
  const canBeCut = mode === 'hokm' && countRemainingExternalTrumps(hand, playedIds, trumpSuit) > 0;
  return hand.every((c) => isLiveMaster(c, gone, mode, trumpSuit) && (c.suit === trumpSuit || !canBeCut));
}

/**
 * Counts how many trumps remain in OTHER players' hands (8 total - played trumps - my trumps).
 */
function countRemainingExternalTrumps(
  myHand: Card[],
  playedIds: Set<string>,
  trumpSuit: Suit | null
): number {
  if (!trumpSuit) return 0;
  let playedTrumps = 0;
  for (const r of RANKS) {
    if (playedIds.has(`${r}-${trumpSuit}`)) playedTrumps++;
  }
  const myTrumps = myHand.filter((c) => c.suit === trumpSuit).length;
  return Math.max(0, 8 - playedTrumps - myTrumps);
}

/**
 * Checks if any opponent committed a Qayd violation that has already been visibly exposed
 * by cards played on the table (never cheats using hidden cards).
 */
export function findExposedViolationForBot(
  state: MatchState,
  botSeat: Seat,
  notices = 1
): QaydClaim | null {
  const round = state.round;
  if (!round || state.settings.ruleMode !== 'qayd' || round.violations.length === 0) {
    return null;
  }

  const botTeam = teamOf(botSeat);
  for (const v of round.violations) {
    if (teamOf(v.offenderSeat) === botTeam) continue;
    if (v.type === 'WRONG_EKKA' || v.type === 'WRONG_SAWA') continue;
    if (fate(state, botSeat, `cheat ${v.playedCard.id}`) >= notices) continue;

    const laterPlayedByOffender: Card[] = [];
    for (const ct of round.completedTricks) {
      if (ct.index > v.trickIndex) {
        const play = ct.plays.find((p) => p.seat === v.offenderSeat);
        if (play) laterPlayedByOffender.push(play.card);
      }
    }
    if (round.currentTrickIndex > v.trickIndex) {
      const play = round.currentTrick.find((p) => p.seat === v.offenderSeat);
      if (play) laterPlayedByOffender.push(play.card);
    }

    const exposedProof = laterPlayedByOffender.find((c) =>
      v.requiredCards.some((req) => req.id === c.id)
    );
    if (exposedProof) {
      return {
        trickIndex: v.trickIndex,
        offenderSeat: v.offenderSeat,
        violationType: v.type,
        playedCardId: v.playedCard.id,
        proofCardId: exposedProof.id,
      };
    }
  }
  return null;
}

export function chooseBotAction(state: MatchState, seat: Seat, mind?: BotMind, rng: () => number = Math.random): BotDecision {
  const round = state.round;
  if (!round) return { kind: 'none' };
  const skill = mind ? SKILLS[mind.level] : STAND_IN;
  const lean = mind ? LEAN[mind.style] : 0;
  const feel = (about: string) => lean + (skill.misjudge ? skill.misjudge * (2 * fate(state, seat, about) - 1) : 0);
  const sunHand = (cards: Card[]) => evaluateSunHand(cards, seat) + feel('sun');
  const hokmHand = (cards: Card[], suit: Suit) => evaluateHokmHand(cards, suit, seat) + feel(suit);

  // 1. Deck cutting
  if (state.phase === 'cutting' && round.turnSeat === seat) {
    return { kind: 'cut', cutIndex: 10 + Math.floor(rng() * 13) };
  }

  // 2. Unified Bidding + Doubling State Machine (all on 5-card hands)
  const isBiddingOrDoubling =
    state.phase === 'bidding_r1' ||
    state.phase === 'bidding_hokm_confirm' ||
    state.phase === 'bidding_r2' ||
    state.phase === 'doubling';

  if (isBiddingOrDoubling && round.biddingPhase !== 'settled') {
    const activeSeat =
      state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
    if (seat !== activeSeat) return { kind: 'none' };

    const hand5 = round.hands[seat];
    const handWithFloor = round.floorCard ? [...hand5, round.floorCard] : [...hand5];
    const bp = round.biddingPhase;

    // Not against a partner who bought: their purchase is worth more than new cards
    const last = round.kashoAsk?.by ?? round.hokmBidderSeat;
    if (isKashoForced(state, seat) || (canCallKasho(state, seat) && (last === null || teamOf(last) !== teamOf(seat)))) return { kind: 'bid', action: 'kasho' };
    if (bp === 'kasho_ask') return { kind: 'bid', action: 'pass' };

    if (skill.bidWorlds > 0) {
      const ahead = bidAhead(state, seat, skill.bidWorlds, lean, rng);
      if (ahead) return ahead;
    }

    // 2a. R1_FRESH (`أول`)
    if (bp === 'r1_fresh') {
      const sunScore = sunHand(handWithFloor);
      const hokmScore = round.floorCard
        ? hokmHand(handWithFloor, round.floorCard.suit)
        : 0;

      if (sunScore >= 31 && sunScore >= hokmScore - 2) {
        return { kind: 'bid', action: 'sun' };
      }
      if (
        canBidAshkal(state, seat) &&
        round.floorCard &&
        sunHand(hand5) >= 27
      ) {
        return { kind: 'bid', action: 'ashkal' };
      }
      if (hokmScore >= 30) {
        return { kind: 'bid', action: 'hokm' };
      }
      return { kind: 'bid', action: 'pass' };
    }

    // 2b. R2_FRESH (`ثاني`) — Hokm2 is unnamed at bid time
    if (bp === 'r2_fresh') {
      const isLastSpeaker = round.r2FreshCount === 3;
      const sunScore = sunHand(handWithFloor);
      const otherSuits = SUITS.filter((s) => s !== round.floorCard?.suit);
      let bestHokm = -99;
      for (const s of otherSuits) {
        const sc = hokmHand(handWithFloor, s);
        if (sc > bestHokm) bestHokm = sc;
      }

      const sunThreshold = isLastSpeaker ? 25.5 : 28;
      const hokmThreshold = isLastSpeaker ? 26.5 : 29;

      if (sunScore >= sunThreshold && sunScore >= bestHokm) {
        return { kind: 'bid', action: 'sun' };
      }
      if (
        canBidAshkal(state, seat) &&
        round.floorCard &&
        sunHand(hand5) >= 26
      ) {
        return { kind: 'bid', action: 'ashkal' };
      }
      if (bestHokm >= hokmThreshold) {
        return { kind: 'bid', action: 'hokm2' };
      }
      return { kind: 'bid', action: 'wala' };
    }

    // 2c. HOKM_ASK (other 3 seats asked after R1 Hokm or R2 Hokm2)
    if (bp === 'hokm_ask') {
      const passAction: BidActionType = 'pass';
      const hokmBidder = round.hokmBidderSeat;
      const partnerHasHokm = hokmBidder !== null && teamOf(hokmBidder) === teamOf(seat);
      const sunScore = sunHand(handWithFloor);

      // Sun beats Hokm (higher bar before overriding own partner's Hokm)
      const sunThreshold = partnerHasHokm ? 37 : 31;
      if (sunScore >= sunThreshold) {
        return { kind: 'bid', action: 'sun' };
      }

      // Ashkal-eligible seats can call Ashkal while Hokm/Hokm2 is live.
      // Not over a partner's Hokm: over many simulated deals that earned less than passing.
      if (!partnerHasHokm && canBidAshkal(state, seat) && sunHand(hand5) >= 28) {
        return { kind: 'bid', action: 'ashkal' };
      }

      // Opposing team only may Double inline during HOKM_ASK
      if (!partnerHasHokm) {
        const defStrength =
          !round.hokm2Pending && round.floorCard
            ? hokmHand(hand5, round.floorCard.suit)
            : sunHand(hand5);
        if (defStrength >= 34) {
          return { kind: 'bid', action: 'double' };
        }
      }

      return { kind: 'bid', action: passAction };
    }

    // 2d. HOKM_CONFIRM (R1 only, exclusive to Hokm bidder — only confirm_hokm or to_sun)
    if (bp === 'hokm_confirm') {
      const currentSuit = round.floorCard?.suit ?? 'spades';
      const currentHokmScore = hokmHand(handWithFloor, currentSuit);
      const sunScore = sunHand(handWithFloor);

      if (sunScore >= 33 && sunScore >= currentHokmScore + 5) {
        return { kind: 'bid', action: 'to_sun' };
      }
      return { kind: 'bid', action: 'confirm_hokm' };
    }

    // 2e. QABLAK (`قبلك`) — asked when an opponent later in bid order called Sun
    if (bp === 'qablak') {
      const sunScore = sunHand(handWithFloor);
      if (sunScore >= 31) {
        return { kind: 'bid', action: 'qablak' };
      }
      return {
        kind: 'bid',
        action: 'pass',
      };
    }

    // 2f. HOKM2_SUIT (R2 Hokm2 buyer picks one of the 3 non-floor suits, or to_sun if undoubled)
    if (bp === 'hokm2_suit') {
      const otherSuits = SUITS.filter((s) => s !== round.floorCard?.suit);
      let bestSuit: Suit = otherSuits[0];
      let bestScore = -99;
      for (const s of otherSuits) {
        const sc = hokmHand(handWithFloor, s);
        if (sc > bestScore) {
          bestScore = sc;
          bestSuit = s;
        }
      }
      const sunScore = sunHand(handWithFloor);
      if (round.doubleLevel === 1 && sunScore >= 33 && sunScore >= bestScore + 5) {
        return { kind: 'bid', action: 'to_sun' };
      }
      return { kind: 'bid', action: 'name_suit', suit: bestSuit };
    }

    // 2f-2. R2 Hokm2 ladder: the buyer names the trump or raises, in the same turn.
    // States 31-34 (3 suits + Triple) and 41-44 (3 suits + Qahwa) have no Pass.
    if ((bp === 'triple' || bp === 'qahwa') && round.hokm2Pending) {
      const otherSuits = SUITS.filter((s) => s !== round.floorCard?.suit);
      let bestSuit: Suit = otherSuits[0];
      let bestHokmScore = -99;
      for (const s of otherSuits) {
        const sc = hokmHand(handWithFloor, s);
        if (sc > bestHokmScore) {
          bestHokmScore = sc;
          bestSuit = s;
        }
      }
      if (bp === 'triple' && bestHokmScore >= 38) {
        return { kind: 'bid', action: 'triple' };
      }
      if (bp === 'qahwa' && bestHokmScore >= 48) {
        return { kind: 'bid', action: 'qahwa' };
      }
      return { kind: 'bid', action: 'name_suit', suit: bestSuit };
    }

    // 2g. Doubling ladder & Sun double (all on 5-card hands)
    const evalHand = seat === round.buyerSeat ? handWithFloor : hand5;
    const suitForEval =
      round.trumpSuit ?? (!round.hokm2Pending ? round.floorCard?.suit ?? null : null);
    const strength =
      round.mode === 'hokm' && suitForEval
        ? hokmHand(evalHand, suitForEval)
        : sunHand(evalHand);

    if (bp === 'double_open_choice' || bp === 'four_open_choice') {
      return {
        kind: 'bid',
        action: strength >= 34 ? 'hokm_open' : 'hokm_close',
      };
    }
    if (bp === 'triple') {
      return { kind: 'bid', action: strength >= 38 ? 'triple' : 'pass' };
    }
    if (bp === 'four') {
      return { kind: 'bid', action: strength >= 42 ? 'four' : 'pass' };
    }
    if (bp === 'qahwa') {
      return { kind: 'bid', action: strength >= 48 ? 'qahwa' : 'pass' };
    }
    if (bp === 'hokm2_double') {
      return { kind: 'bid', action: strength >= 34 ? 'double' : 'pass' };
    }
    if (bp === 'sun_double') {
      return { kind: 'bid', action: strength >= 33 ? 'double' : 'pass' };
    }
    return { kind: 'bid', action: 'pass' };
  }

  // 4b. React to opponent's pending Sawa in Free mode (since all 4 hands are revealed)
  if (state.phase === 'sawa_pending' && round.pendingSawa && round.mode) {
    if (teamOf(round.pendingSawa.seat) !== teamOf(seat)) {
      const isGuaranteed = canClaimSawa(round, round.pendingSawa.seat);
      if (!isGuaranteed && fate(state, seat, 'wrong sawa') < skill.qayd) {
        return { kind: 'qayd_sawa' };
      }
      return { kind: 'accept_sawa' };
    }
    return { kind: 'none' };
  }

  // 5. Card-Counting Tactical Play
  if (
    state.phase === 'playing' &&
    !round.awaitingLastTrickFinalize &&
    round.turnSeat === seat &&
    round.mode
  ) {
    const hand = round.hands[seat];
    if (hand.length === 0) return { kind: 'none' };

    const exposedQayd = findExposedViolationForBot(state, seat, skill.qayd);
    if (exposedQayd) {
      return { kind: 'qayd', claim: exposedQayd };
    }

    // Catch exposed Wrong Ekka if an opponent called Ekka on a non-master card and a higher card dropped
    if (state.settings.ruleMode === 'qayd' && round.mode === 'hokm') {
      const playedIdsNow = getPlayedCardIds(state, seat, skill.memory);
      const exposedEkka = round.violations.find(
        (v) =>
          v.type === 'WRONG_EKKA' &&
          teamOf(v.offenderSeat) !== teamOf(seat) &&
          fate(state, seat, `ekka ${v.playedCard.id}`) < skill.qayd &&
          (v.requiredCards.some((rc) => playedIdsNow.has(rc.id)) ||
            round.hands[seat].some((hc) => v.requiredCards.some((rc) => rc.id === hc.id)))
      );
      if (exposedEkka) {
        return { kind: 'qayd_ekka' };
      }
    }

    // Declare projects on Trick 1 before playing
    if (
      round.currentTrickIndex === 0 &&
      round.availableProjects[seat].length > 0 &&
      round.declaredProjects[seat].length === 0 &&
      (skill.projects === 1 || fate(state, seat, 'projects') < skill.projects)
    ) {
      return { kind: 'declare_projects' };
    }

    // Claim Sawa on lead when no card still out can beat this hand
    if (
      round.currentTrick.length === 0 &&
      round.hands[seat].length >= 1 &&
      round.hands[seat].length <= skill.sawa &&
      holdsOnlyWinners(hand, getPlayedCardIds(state, seat, skill.memory), round.mode, round.trumpSuit)
    ) {
      return { kind: 'sawa' };
    }

    const { legalCards } = getLegalCards(
      hand,
      seat,
      round.currentTrick,
      round.mode,
      round.trumpSuit,
      round.hokmOpenMode
    );
    if (legalCards.length === 0) return { kind: 'none' };
    if (skill.slip && rng() < skill.slip) {
      return { kind: 'play', cardId: legalCards[Math.floor(rng() * legalCards.length)].id };
    }

    const mode = round.mode;
    const trumpSuit = round.trumpSuit;
    const playedIds = getPlayedCardIds(state, seat, skill.memory);
    const externalTrumps = countRemainingExternalTrumps(hand, playedIds, trumpSuit);
    const onBuyerTeam = teamOf(seat) === round.buyerTeam;

    if (skill.worlds > 0) {
      const card = bestCard(round, seat, legalCards, skill.worlds, rng);
      const isEkka =
        mode === 'hokm' && state.settings.ruleMode === 'qayd' && round.currentTrick.length === 0 &&
        card.suit !== trumpSuit && card.rank !== 'A' && isLiveMaster(card, playedIds, mode, trumpSuit);
      return { kind: 'play', cardId: card.id, declareEkka: isEkka };
    }

    // --- CASE A: LEADING THE TRICK ---
    if (round.currentTrick.length === 0) {
      // 1. In Hokm, if on buyer team and enemies still hold trumps, pull trumps with live master trump (J / master 9)
      if (mode === 'hokm' && trumpSuit && onBuyerTeam && externalTrumps > 0) {
        const masterTrump = legalCards.find(
          (c) =>
            c.suit === trumpSuit &&
            isLiveMaster(c, playedIds, mode, trumpSuit) &&
            (c.rank === 'J' || c.rank === '9' || hand.filter((h) => h.suit === trumpSuit).length >= 3)
        );
        if (masterTrump) return { kind: 'play', cardId: masterTrump.id };
      }

      // 2. Lead a live master non-trump card (A, or 10/K whose higher cards dropped)
      // In Free Hokm, announce Ekka ("إكة!") when leading a true live master non-trump other than an Ace
      const masterSide = legalCards.find(
        (c) => c.suit !== trumpSuit && isLiveMaster(c, playedIds, mode, trumpSuit)
      );
      if (masterSide && (mode === 'sun' || externalTrumps === 0 || masterSide.rank === 'A')) {
        return {
          kind: 'play',
          cardId: masterSide.id,
          declareEkka: skill.ekka && mode === 'hokm' && state.settings.ruleMode === 'qayd' && masterSide.rank !== 'A',
        };
      }

      // 3. Lead a safe low card (avoid breaking a protected 10 or leading bare 10)
      const safeLeads = [...legalCards].sort((a, b) => {
        const aRisk = discardPenalty(a, hand, playedIds, mode, trumpSuit);
        const bRisk = discardPenalty(b, hand, playedIds, mode, trumpSuit);
        return aRisk - bRisk;
      });
      return { kind: 'play', cardId: safeLeads[0].id };
    }

    // --- CASE B: FOLLOWING IN THE TRICK ---
    const leadSuit = round.currentTrick[0].card.suit;
    const currentBest = getCurrentTrickWinner(round.currentTrick, mode, trumpSuit)!;
    const partnerWinning = teamOf(currentBest.seat) === teamOf(seat);
    const isLastToAct = round.currentTrick.length === 3;
    const trickPointsSoFar = round.currentTrick.reduce(
      (s, p) => s + getCardAbnat(p.card, mode, trumpSuit),
      0
    );

    if (partnerWinning) {
      const partnerCardIsMaster =
        isLiveMaster(currentBest.card, playedIds, mode, trumpSuit) &&
        (mode === 'sun' || currentBest.card.suit === trumpSuit || externalTrumps === 0);
      const safeToFeed = isLastToAct || partnerCardIsMaster;

      if (safeToFeed) {
        // Feed points to partner (التنقيط): prefer 10 or K/Q, avoid wasting trump or live master A if 10 exists
        const feedCandidates = legalCards
          .filter((c) => c.suit !== trumpSuit && !isLiveMaster(c, playedIds, mode, trumpSuit))
          .sort((a, b) => SUN_ABNAT[b.rank] - SUN_ABNAT[a.rank]);
        if (feedCandidates.length > 0 && SUN_ABNAT[feedCandidates[0].rank] >= 4) {
          return { kind: 'play', cardId: feedCandidates[0].id };
        }
      }

      // Discard lowest-risk card (protecting 10s, Aces, and trumps)
      const safeDump = [...legalCards].sort(
        (a, b) =>
          discardPenalty(a, hand, playedIds, mode, trumpSuit) -
          discardPenalty(b, hand, playedIds, mode, trumpSuit)
      );
      return { kind: 'play', cardId: safeDump[0].id };
    }

    // Opponent is currently winning -> find legal cards that beat currentBest
    const winningCards = legalCards.filter(
      (c) => compareCardInTrick(c, currentBest.card, leadSuit, mode, trumpSuit) > 0
    );

    if (winningCards.length > 0) {
      if (isLastToAct) {
        // Last seat: win with the cheapest card (or highest point card if equally safe)
        winningCards.sort(
          (a, b) =>
            getCardPowerInSuit(a, mode, trumpSuit) - getCardPowerInSuit(b, mode, trumpSuit)
        );
        return { kind: 'play', cardId: winningCards[0].id };
      }

      // Opponent still behind us: if trick has valuable Abnat (>= 10), take firmly with a live master
      if (trickPointsSoFar >= 10) {
        const strongMaster = winningCards.find((c) =>
          isLiveMaster(c, playedIds, mode, trumpSuit)
        );
        if (strongMaster) return { kind: 'play', cardId: strongMaster.id };
      }

      // Otherwise win economically
      winningCards.sort(
        (a, b) =>
          getCardPowerInSuit(a, mode, trumpSuit) - getCardPowerInSuit(b, mode, trumpSuit)
      );
      return { kind: 'play', cardId: winningCards[0].id };
    }

    // Cannot win -> smart low-value discard (التهريب)
    const dump = [...legalCards].sort(
      (a, b) =>
        discardPenalty(a, hand, playedIds, mode, trumpSuit) -
        discardPenalty(b, hand, playedIds, mode, trumpSuit)
    );
    return { kind: 'play', cardId: dump[0].id };
  }

  return { kind: 'none' };
}

/**
 * Higher score = card is MORE valuable to KEEP (should not be discarded when losing a trick).
 */
function discardPenalty(
  card: Card,
  hand: Card[],
  playedIds: Set<string>,
  mode: GameMode,
  trumpSuit: Suit | null
): number {
  const isTrump = mode === 'hokm' && card.suit === trumpSuit;
  let penalty = isTrump ? HOKM_TRUMP_ABNAT[card.rank] + 30 : SUN_ABNAT[card.rank];

  // Strongly protect live masters (A, or master 10/K)
  if (isLiveMaster(card, playedIds, mode, trumpSuit)) {
    penalty += 25;
  }

  // Protect a 10 that has a guard card in the same suit (throw the guard 7/8/9 instead)
  if (card.rank === '10' && !isTrump) {
    const suitCount = hand.filter((c) => c.suit === card.suit).length;
    if (suitCount >= 2) penalty += 14;
  }

  // Slightly prefer keeping at least 1 guard for a non-master 10 in hand
  if (card.rank !== '10' && !isTrump) {
    const suitCards = hand.filter((c) => c.suit === card.suit);
    if (suitCards.length === 2 && suitCards.some((c) => c.rank === '10')) {
      penalty += 6; // prefer discarding from a suit without a 10
    }
  }

  return penalty;
}
