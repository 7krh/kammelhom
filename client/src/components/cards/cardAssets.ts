import type { Card, Rank, Suit, TablePreferences } from '@kammelhom/engine';
import { settings } from '../../settings';
import { cardFaceUrl } from './cardFace';
import { dir } from '../../i18n';
import { computeStageMetrics, getStageRegion, selectLayoutMode } from '../../layout/stageAdapter';

export const CARD_ASPECT_RATIO = 78 / 116;

/** The back this player has chosen. styles/clean.css has the same two for `.card-back`. */
export const cardBackUrl = ({ cardBack } = settings()): string => `assets/cards/kammelhom-back${cardBack === 'black' ? '-black' : ''}.webp`;

/** The rug this player has chosen, in the shape it gets on this screen (look.css). */
export const rugUrl = ({ rug, look } = settings()): string => {
  const { rugWidth, rugHeight } = getStageRegion(computeStageMetrics(window.innerWidth, window.innerHeight));
  const long = rugWidth / rugHeight;
  const shape = long < 1.1 && rug === 'red' ? 'rug' : 'wide';
  return `assets/${look === 'clean' ? 'clean' : 'look'}/${shape}-${rug}.webp`;
};

/** The sand and everything around the rug, the largest picture of the table. The waiting room loads it ahead. */
export const roomUrl = ({ look } = settings()): string =>
  look === 'clean' ? 'assets/clean/ground.webp' : `assets/look/room-${selectLayoutMode(window.innerWidth, window.innerHeight) === 'phone' ? 'phone' : 'wide'}.webp`;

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

/** The J/Q/K figures: the classic ones, or our own drawing. */
export function getCourtArtUrl(card: Pick<Card, 'rank' | 'suit'>, { cardFaces } = settings()): string {
  return `assets/cards/${cardFaces === 'classic' ? 'classic' : 'courts'}/${card.rank}-${card.suit}.webp`;
}

let rugDone: () => void;
let picturesDone: () => void;
/** On a slow line the sounds would keep the table waiting, so they come after its rug, and most after all pictures. */
export const rugReady = new Promise<void>((done) => (rugDone = done));
export const picturesReady = new Promise<void>((done) => (picturesDone = done));

/** The badge with ضد or VS before a match. */
export const versusUrl = (): string => `assets/look/versus-${dir() === 'rtl' ? 'ar' : 'en'}.webp`;

const load = (url: string) =>
  new Promise<unknown>((done) => {
    const img = new Image();
    img.onload = img.onerror = done;
    img.src = url;
  });

const courts = (from = settings()) => [...BALOOT_VALID_SUITS].flatMap((suit) => (['J', 'Q', 'K'] as Rank[]).map((rank) => getCourtArtUrl({ rank, suit }, from)));

/** The pictures of another look come before the change, so no card and no rug is ever blank. */
export function loadLook(patch: Partial<TablePreferences>): Promise<unknown> {
  const next = { ...settings(), ...patch };
  return Promise.all([rugUrl(next), roomUrl(next), cardBackUrl(next), ...(patch.cardFaces ? courts(next) : []), ...(patch.look === 'camp' ? campUrls() : [])].map(load));
}

/** Somebody sits down while pictures still load: who plays, the backs of their cards and their faces go before the rug and what the menu asked for. */
export function preloadSeats(faces: (string | undefined)[]): void {
  const plates = settings().look === 'clean' ? [] : [...['them', 'us'].map((side) => `assets/look/vs-plate-${side}.webp`), versusUrl()];
  for (const url of [cardBackUrl(), ...faces, ...plates]) {
    if (!url) continue;
    const img = new Image();
    img.fetchPriority = 'high';
    img.src = url;
  }
}

/** What only the camp look shows at the table. */
const campUrls = (): string[] => [
  'assets/look/paper.webp',
  'assets/look/vs-plate-us.webp',
  'assets/look/vs-plate-them.webp',
  versusUrl(),
  ...['clock', 'clock-cord', 'clock-hot', 'clock-ember', 'f-bid', 'f-bid-dark', 'f-bid-gold', 'suits'].map((n) => `assets/look/${n}.webp`),
  ...['sun', 'hokm', 'dealer'].flatMap((mark) => [`assets/look/mark-${mark}-seat.webp`, `assets/look/mark-${mark}-dock.webp`]),
];

/**
 * Called once the rug is there. Preloads the original card back and the pictures of the table once for smooth first-frame playback.
 */
let preloaded = false;
export function preloadCoreCardAssets(): void {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  rugDone();
  const coreUrls = [
    cardBackUrl(),
    rugUrl(),
    ...(settings().look === 'clean' ? [] : campUrls()),
    ...courts(),
    ...[...BALOOT_VALID_SUITS].flatMap((suit) => [...BALOOT_VALID_RANKS].map((rank) => cardFaceUrl({ rank, suit }))),
  ];
  void Promise.all(coreUrls.map(load)).then(picturesDone);
}
