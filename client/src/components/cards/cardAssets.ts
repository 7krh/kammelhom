import type { Card, Rank, Suit } from '@kammelhom/engine';
import { settings } from '../../settings';
import { cardFaceUrl } from './cardFace';
import { dir } from '../../i18n';
import { computeStageMetrics, getStageRegion, selectLayoutMode } from '../../layout/stageAdapter';

export const CARD_ASPECT_RATIO = 78 / 116;

export const DEFAULT_CARD_BACK = 'assets/cards/kammelhom-back.webp';

/** The rug this player has chosen, in the shape it gets on this screen (look.css). */
export const rugUrl = (): string => {
  const { rug } = settings();
  const { rugWidth, rugHeight } = getStageRegion(computeStageMetrics(window.innerWidth, window.innerHeight));
  const long = rugWidth / rugHeight;
  const shape = long < 1.1 ? 'rug' : rug !== 'red' ? 'wide' : long >= 1.9 ? 'low' : long >= 1.35 ? 'wide' : 'short';
  return `assets/look/${shape}-${rug}.webp`;
};

/** The sand and everything around the rug, the largest picture of the table. The waiting room loads it ahead. */
export const roomUrl = (): string =>
  `assets/look/room-${selectLayoutMode(window.innerWidth, window.innerHeight) === 'phone' ? 'phone' : 'wide'}.webp`;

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

/** The J/Q/K figures, our own drawing. */
export function getCourtArtUrl(card: Pick<Card, 'rank' | 'suit'>): string {
  return `assets/cards/courts/${card.rank}-${card.suit}.webp`;
}

let rugDone: () => void;
let picturesDone: () => void;
/** On a slow line the sounds would keep the table waiting, so they come after its rug, and most after all pictures. */
export const rugReady = new Promise<void>((done) => (rugDone = done));
export const picturesReady = new Promise<void>((done) => (picturesDone = done));

/** The badge with ضد or VS before a match. */
export const versusUrl = (): string => `assets/look/versus-${dir() === 'rtl' ? 'ar' : 'en'}.webp`;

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
    'assets/look/paper.webp',
    ...['sun', 'ashkal', 'hokm', 'suit'].map((seal) => `assets/look/seal-${seal}.webp`),
    'assets/look/vs-plate-us.webp',
    'assets/look/vs-plate-them.webp',
    versusUrl(),
    ...['clock', 'clock-cord', 'clock-hot', 'f-bid', 'f-bid-dark', 'suits', 'dent-felt', 'dent-leather'].map((n) => `assets/look/${n}.webp`),
    ...['sun', 'hokm', 'dealer'].flatMap((mark) => [`assets/look/mark-${mark}-seat.webp`, `assets/look/mark-${mark}-dock.webp`]),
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
