import {
  HOKM_TRUMP_STRENGTH,
  compareCardInTrick,
  getCardAbnat,
} from './deck.js';
import {
  Card,
  GameMode,
  HokmOpenMode,
  Seat,
  Suit,
  TrickPlay,
  ViolationType,
  teamOf,
} from './types.js';

export interface LegalityCheckResult {
  isLegal: boolean;
  legalCards: Card[];
  violationType?: ViolationType;
  requiredCards?: Card[];
  reasonAr?: string;
}

export function getCurrentTrickWinner(
  plays: TrickPlay[],
  mode: GameMode,
  trumpSuit: Suit | null
): TrickPlay | null {
  if (plays.length === 0) return null;
  const leadSuit = plays[0].card.suit;
  let best = plays[0];
  for (let i = 1; i < plays.length; i++) {
    if (compareCardInTrick(plays[i].card, best.card, leadSuit, mode, trumpSuit) > 0) {
      best = plays[i];
    }
  }
  return best;
}

export function computeTrickAbnat(
  plays: TrickPlay[],
  mode: GameMode,
  trumpSuit: Suit | null,
  isLastTrick: boolean
): number {
  const sum = plays.reduce((acc, p) => acc + getCardAbnat(p.card, mode, trumpSuit), 0);
  return sum + (isLastTrick ? 10 : 0);
}

/**
 * Computes the exact legal cards in Saudi Baloot — including:
 * - Following lead suit (`NO_FOLLOW_SUIT` / قاطع)
 * - Cutting (`NO_TRUMP_CUT` / ما دق بحكم) when opponent is winning in Hokm
 * - Over-trumping (`NO_OVERTRUMP` / ما كبر بحكم) when trump is led or cutting an opponent's trump
 * - Free discard (التهريب) when partner is winning the trick or when unable to beat opponent's trump
 * - Closed Hokm (`CLOSED_HOKM_LEAD` / ربع في الدبل) restriction on leading trump before trump is broken
 *
 * TODO(Section 8 / UNVERIFIED): trace still required for two standard-rules nuances:
 *   1. Non-trump covering in Hokm (whether following a non-trump led suit requires playing a higher card
 *      of that suit; Qayd tabs only name `ما كبر بحكم` = trump over-trump).
 *   2. Partner-win certainty when void in the led suit in Hokm (current rule treats any partner-winning
 *      state as free discard matching `خويك ماكلها`).
 * Do NOT silently change Qayd violation classification here until verified against live traces.
 */
export function getLegalCards(
  hand: Card[],
  seat: Seat,
  trickPlays: TrickPlay[],
  mode: GameMode,
  trumpSuit: Suit | null,
  hokmOpenMode: HokmOpenMode,
  trumpBroken: boolean
): {
  legalCards: Card[];
  expectedViolationIfBroken?: ViolationType;
  reasonAr?: string;
} {
  if (hand.length === 0) {
    return { legalCards: [] };
  }

  // Case 1: Leading the trick
  if (trickPlays.length === 0) {
    if (mode === 'hokm' && trumpSuit && hokmOpenMode === 'closed' && !trumpBroken) {
      const nonTrumps = hand.filter((c) => c.suit !== trumpSuit);
      if (nonTrumps.length > 0) {
        return {
          legalCards: nonTrumps,
          expectedViolationIfBroken: 'CLOSED_HOKM_LEAD',
          reasonAr: 'لا يجوز بدء الأكلة بورقة حكم في اللعب المقفول قبل كسر الحكم',
        };
      }
    }
    return { legalCards: [...hand] };
  }

  // Case 2: Following in the trick
  const leadSuit = trickPlays[0].card.suit;
  const bestPlay = getCurrentTrickWinner(trickPlays, mode, trumpSuit)!;
  const partnerIsWinning = teamOf(bestPlay.seat) === teamOf(seat);
  const sameSuitCards = hand.filter((c) => c.suit === leadSuit);

  // Subcase 2A: Player holds cards of the led suit
  if (sameSuitCards.length > 0) {
    // In Hokm, if trump is led, player must over-trump the current highest trump if able
    if (mode === 'hokm' && trumpSuit && leadSuit === trumpSuit) {
      const bestPower = HOKM_TRUMP_STRENGTH[bestPlay.card.rank];
      const higherTrumps = sameSuitCards.filter(
        (c) => HOKM_TRUMP_STRENGTH[c.rank] > bestPower
      );
      if (higherTrumps.length > 0) {
        return {
          legalCards: higherTrumps,
          expectedViolationIfBroken: 'NO_OVERTRUMP',
          reasonAr: 'يجب تعلية ورقة الحكم لوجود ورقة حكم أعلى في اليد',
        };
      }
    }
    return {
      legalCards: sameSuitCards,
      expectedViolationIfBroken: 'NO_FOLLOW_SUIT',
      reasonAr: 'يجب متابعة نفس لون الأكلة (عدم التهريب مع وجود اللون)',
    };
  }

  // Subcase 2B: Player is void in led suit
  if (mode === 'sun' || !trumpSuit) {
    return { legalCards: [...hand] };
  }

  // Hokm void in led suit:
  // If partner is currently winning the trick (خويك ماكلها), cutting is NOT forced!
  if (partnerIsWinning) {
    return { legalCards: [...hand] };
  }

  // Opponent is currently winning the trick
  const trumpsInHand = hand.filter((c) => c.suit === trumpSuit);
  if (trumpsInHand.length === 0) {
    return { legalCards: [...hand] };
  }

  const bestIsTrump = bestPlay.card.suit === trumpSuit;
  if (!bestIsTrump) {
    // Must cut (القطع) with any trump
    return {
      legalCards: trumpsInHand,
      expectedViolationIfBroken: 'NO_TRUMP_CUT',
      reasonAr: 'يجب القطع بورقة حكم لأن الخصم آكل الأكلة وتملك حكماً',
    };
  }

  // Opponent already cut with a trump -> must over-trump ONLY if player holds a higher trump
  const bestTrumpPower = HOKM_TRUMP_STRENGTH[bestPlay.card.rank];
  const higherTrumps = trumpsInHand.filter(
    (c) => HOKM_TRUMP_STRENGTH[c.rank] > bestTrumpPower
  );
  if (higherTrumps.length > 0) {
    return {
      legalCards: higherTrumps,
      expectedViolationIfBroken: 'NO_OVERTRUMP',
      reasonAr: 'يجب تعلية القطع بورقة حكم أعلى من ورقة الخصم',
    };
  }

  // Cannot beat opponent's trump -> free discard (تهريب مسموح)
  return { legalCards: [...hand] };
}

/**
 * Checks whether playing `card` is legal, and if not, identifies Qayd violation.
 */
export function evaluateCardPlay(
  hand: Card[],
  card: Card,
  seat: Seat,
  trickPlays: TrickPlay[],
  mode: GameMode,
  trumpSuit: Suit | null,
  hokmOpenMode: HokmOpenMode,
  trumpBroken: boolean
): LegalityCheckResult {
  const { legalCards, expectedViolationIfBroken, reasonAr } = getLegalCards(
    hand,
    seat,
    trickPlays,
    mode,
    trumpSuit,
    hokmOpenMode,
    trumpBroken
  );

  if (legalCards.some((c) => c.id === card.id)) {
    return { isLegal: true, legalCards };
  }

  // Distinguish between failing to follow suit vs failing to over-trump when trump is led
  let violationType = expectedViolationIfBroken ?? 'NO_FOLLOW_SUIT';
  let finalReason = reasonAr ?? 'مخالفة في لعب الورقة';

  if (
    trickPlays.length > 0 &&
    mode === 'hokm' &&
    trumpSuit &&
    trickPlays[0].card.suit === trumpSuit &&
    card.suit !== trumpSuit
  ) {
    violationType = 'NO_FOLLOW_SUIT';
    finalReason = 'لم يتبع لون الحكم رغم امتلاكه ورق حكم';
  } else if (
    violationType === 'NO_OVERTRUMP' &&
    mode === 'hokm' &&
    trumpSuit &&
    card.suit !== trumpSuit
  ) {
    // Played a non-trump when required to over-trump an opponent's trump
    violationType = 'NO_TRUMP_CUT';
    finalReason = 'لم يقطع ولم يعلّي على حكم الخصم رغم امتلاكه حكماً أعلى';
  }

  return {
    isLegal: false,
    legalCards,
    violationType,
    requiredCards: legalCards,
    reasonAr: finalReason,
  };
}
