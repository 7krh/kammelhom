import type { Card, Rank, Suit } from '@kammelhom/engine';
import { settings } from '../../settings';
import { cardFaceUrl } from './cardFace';

export const CARD_ASPECT_RATIO = 78 / 116;

export const DEFAULT_CARD_BACK = 'assets/cards/kammelhom-back.webp';

/** The rug this player has chosen. */
export const rugUrl = (): string => {
  const { rug } = settings();
  return `assets/table/sadu-flat${rug === 'red' ? '' : `-${rug}`}.webp`;
};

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
  return `assets/cards/courts/${card.rank}-${card.suit}.webp`;
}

let rugDone: () => void;
let picturesDone: () => void;
/** On a slow line the sounds would keep the table waiting, so they come after its rug, and most after all pictures. */
export const rugReady = new Promise<void>((done) => (rugDone = done));
export const picturesReady = new Promise<void>((done) => (picturesDone = done));

/**
 * Called once the rug is there. Preloads the original card back and the pictures of the table once for smooth first-frame playback.
 */
let preloaded = false;
export function preloadCoreCardAssets(): void {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  rugDone();
  const coreUrls = [
    DEFAULT_CARD_BACK,
    rugUrl(),
    'assets/cards/dealer-chip.webp',
    ...[...BALOOT_VALID_SUITS].flatMap((suit) =>
      (['J', 'Q', 'K'] as Rank[]).map((rank) => getCourtArtUrl({ rank, suit }))
    ),
    ...[...BALOOT_VALID_SUITS].flatMap((suit) => [...BALOOT_VALID_RANKS].map((rank) => cardFaceUrl({ rank, suit }))),
  ];
  const loaded = coreUrls.map(
    (url) =>
      new Promise<unknown>((done) => {
        const img = new Image();
        img.onload = img.onerror = done;
        img.src = url;
      })
  );
  void Promise.all(loaded).then(picturesDone);
}
