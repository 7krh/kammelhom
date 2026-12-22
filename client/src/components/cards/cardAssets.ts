import type { Card, Rank, Suit } from '@kammelhom/engine';

export const CARD_ASPECT_RATIO = 78 / 116;

export const DEFAULT_CARD_BACK = '/assets/cards/kammelhom-back.webp';

export const BALOOT_VALID_RANKS: ReadonlySet<Rank> = new Set([
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
]);

export const BALOOT_VALID_SUITS: ReadonlySet<Suit> = new Set([
  'clubs',
  'diamonds',
  'hearts',
  'spades',
]);

/** Classic J/Q/K figure (public domain, Byron Knoll's vector-playing-cards). */
export function getCourtArtUrl(card: Pick<Card, 'rank' | 'suit'>): string {
  return `/assets/cards/courts/${card.rank}-${card.suit}.webp`;
}

/**
 * Preloads the original card back and common FX sprites once for smooth first-frame playback.
 */
let preloaded = false;
export function preloadCoreCardAssets(): void {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  const coreUrls = [
    DEFAULT_CARD_BACK,
    '/assets/fx/card-glow.webp',
    '/assets/fx/halo-shine.webp',
    '/assets/fx/star-glow.webp',
    '/assets/table/sadu-flat.webp',
    '/assets/cards/dealer-chip.webp',
    ...[...BALOOT_VALID_SUITS].flatMap((suit) =>
      (['J', 'Q', 'K'] as Rank[]).map((rank) => getCourtArtUrl({ rank, suit }))
    ),
  ];
  for (const url of coreUrls) {
    const img = new Image();
    img.src = url;
  }
}
