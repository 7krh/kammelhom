import { Card, GameMode, Rank, Suit } from './types.js';

export const SUITS: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
export const RANKS: Rank[] = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export const SUIT_NAMES_AR: Record<Suit, string> = {
  spades: 'سبيت',
  hearts: 'هاص',
  diamonds: 'ديمن',
  clubs: 'شيريا',
};

export const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

export const RANK_NAMES_AR: Record<Rank, string> = {
  '7': '7',
  '8': '8',
  '9': '9',
  '10': '10',
  J: 'ولد',
  Q: 'بنت',
  K: 'شايب',
  A: 'أكة',
};

export const SEQUENCE_ORDER: Record<Rank, number> = {
  '7': 0,
  '8': 1,
  '9': 2,
  '10': 3,
  J: 4,
  Q: 5,
  K: 6,
  A: 7,
};

// Sun rank strength (lowest 0 -> highest 7)
export const SUN_STRENGTH: Record<Rank, number> = {
  '7': 0,
  '8': 1,
  '9': 2,
  J: 3,
  Q: 4,
  K: 5,
  '10': 6,
  A: 7,
};

// Hokm trump suit strength (lowest 0 -> highest 7)
export const HOKM_TRUMP_STRENGTH: Record<Rank, number> = {
  '7': 0,
  '8': 1,
  Q: 2,
  K: 3,
  '10': 4,
  A: 5,
  '9': 6,
  J: 7,
};

export const SUN_ABNAT: Record<Rank, number> = {
  '7': 0,
  '8': 0,
  '9': 0,
  J: 2,
  Q: 3,
  K: 4,
  '10': 10,
  A: 11,
};

export const HOKM_TRUMP_ABNAT: Record<Rank, number> = {
  '7': 0,
  '8': 0,
  Q: 3,
  K: 4,
  '10': 10,
  A: 11,
  '9': 14,
  J: 20,
};

export function createCard(suit: Suit, rank: Rank): Card {
  return { id: `${rank}-${suit}`, suit, rank };
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push(createCard(suit, rank));
    }
  }
  return deck;
}

/** Unpredictable random number in [0, 1), unlike `Math.random`. Works in Node and browsers. */
export function secureRandom(): number {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

export function shuffleDeck(cards: Card[], rng: () => number = secureRandom): Card[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * قص الورق — Cut the 32-card deck at cutIndex (between 4 and 28).
 */
export function cutDeck(cards: Card[], cutIndex: number): Card[] {
  const clamped = Math.max(4, Math.min(cards.length - 4, Math.floor(cutIndex)));
  return [...cards.slice(clamped), ...cards.slice(0, clamped)];
}

export function getCardAbnat(card: Card, mode: GameMode, trumpSuit: Suit | null): number {
  if (mode === 'hokm' && trumpSuit && card.suit === trumpSuit) {
    return HOKM_TRUMP_ABNAT[card.rank];
  }
  return SUN_ABNAT[card.rank];
}

export function getCardPowerInSuit(card: Card, mode: GameMode, trumpSuit: Suit | null): number {
  if (mode === 'hokm' && trumpSuit && card.suit === trumpSuit) {
    return HOKM_TRUMP_STRENGTH[card.rank];
  }
  return SUN_STRENGTH[card.rank];
}

export function compareCardInTrick(
  challenger: Card,
  currentBest: Card,
  leadSuit: Suit,
  mode: GameMode,
  trumpSuit: Suit | null
): number {
  const isChallengerTrump = mode === 'hokm' && trumpSuit === challenger.suit;
  const isBestTrump = mode === 'hokm' && trumpSuit === currentBest.suit;

  if (isChallengerTrump && !isBestTrump) return 1;
  if (!isChallengerTrump && isBestTrump) return -1;
  if (isChallengerTrump && isBestTrump) {
    return HOKM_TRUMP_STRENGTH[challenger.rank] - HOKM_TRUMP_STRENGTH[currentBest.rank];
  }

  const isChallengerLead = challenger.suit === leadSuit;
  const isBestLead = currentBest.suit === leadSuit;
  if (isChallengerLead && !isBestLead) return 1;
  if (!isChallengerLead && isBestLead) return -1;
  if (isChallengerLead && isBestLead) {
    return SUN_STRENGTH[challenger.rank] - SUN_STRENGTH[currentBest.rank];
  }
  return 0;
}

export function sortHand(cards: Card[], mode: GameMode | null, trumpSuit: Suit | null): Card[] {
  // Alternating colors: spades (black), hearts (red), clubs (black), diamonds (red)
  // If trumpSuit exists, put trump on the rightmost side (index 0 in RTL)
  const baseOrder: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
  const suitOrder =
    mode === 'hokm' && trumpSuit
      ? [trumpSuit, ...baseOrder.filter((s) => s !== trumpSuit)]
      : baseOrder;

  return [...cards].sort((a, b) => {
    const suitDiff = suitOrder.indexOf(a.suit) - suitOrder.indexOf(b.suit);
    if (suitDiff !== 0) return suitDiff;
    const effectiveMode = mode ?? 'sun';
    return (
      getCardPowerInSuit(b, effectiveMode, trumpSuit) -
      getCardPowerInSuit(a, effectiveMode, trumpSuit)
    );
  });
}
