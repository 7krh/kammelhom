import type { Card, Rank, Suit } from '@kammelhom/engine';

/** Each symbol is centred in [-12..12]. */
const SUITS: Record<Suit, { color: string; shape: string }> = {
  spades: {
    color: '#14171d',
    shape: '<path d="M 0,-11.6 C -1.9,-8.2 -9.6,-2.1 -9.6,3.1 C -9.6,6.5 -6.8,8.5 -3.9,8.5 C -2.1,8.5 -0.9,7.6 -0.3,6.6 C -0.4,8.7 -1.5,10.2 -3.6,11.4 L 3.6,11.4 C 1.5,10.2 0.4,8.7 0.3,6.6 C 0.9,7.6 2.1,8.5 3.9,8.5 C 6.8,8.5 9.6,6.5 9.6,3.1 C 9.6,-2.1 1.9,-8.2 0,-11.6 Z"/>',
  },
  hearts: {
    color: '#d51d24',
    shape: '<path d="M 0,11.0 C -1.8,8.0 -10.0,2.1 -10.0,-3.3 C -10.0,-7.1 -7.2,-10.0 -3.9,-10.0 C -1.8,-10.0 -0.5,-8.8 0,-7.2 C 0.5,-8.8 1.8,-10.0 3.9,-10.0 C 7.2,-10.0 10.0,-7.1 10.0,-3.3 C 10.0,2.1 1.8,8.0 0,11.0 Z"/>',
  },
  diamonds: {
    color: '#d51d24',
    shape: '<path d="M 0,-11.5 C 2.1,-6.4 5.1,-2.5 9.0,0 C 5.1,2.5 2.1,6.4 0,11.5 C -2.1,6.4 -5.1,2.5 -9.0,0 C -5.1,-2.5 -2.1,-6.4 0,-11.5 Z"/>',
  },
  clubs: {
    color: '#14171d',
    shape:
      '<circle cx="0" cy="-5.1" r="4.65" /><circle cx="-5.3" cy="1.9" r="4.45" /><circle cx="5.3" cy="1.9" r="4.45" /><circle cx="0" cy="0.6" r="2.75" /><path d="M -0.85,2.7 C -0.95,6.9 -2.0,9.6 -4.0,11.2 L 4.0,11.2 C 2.0,9.6 0.95,6.9 0.85,2.7 Z" />',
  },
};

const suitAt = (suit: Suit, x: number, y: number, scale: number, inverted = false) =>
  `<g transform="translate(${x}, ${y}) scale(${scale})${inverted ? ' rotate(180)' : ''}" fill="${SUITS[suit].color}">${SUITS[suit].shape}</g>`;

interface PipSpec {
  x: number;
  y: number;
  inverted?: boolean;
}

/** Where the suit symbols sit on number cards */
const PIP_LAYOUTS: Record<'7' | '8' | '9' | '10', PipSpec[]> = {
  '7': [
    { x: 68, y: 66 },
    { x: 132, y: 66 },
    { x: 100, y: 107 },
    { x: 68, y: 148 },
    { x: 132, y: 148 },
    { x: 68, y: 230, inverted: true },
    { x: 132, y: 230, inverted: true },
  ],
  '8': [
    { x: 68, y: 66 },
    { x: 132, y: 66 },
    { x: 100, y: 107 },
    { x: 68, y: 148 },
    { x: 132, y: 148 },
    { x: 100, y: 189, inverted: true },
    { x: 68, y: 230, inverted: true },
    { x: 132, y: 230, inverted: true },
  ],
  '9': [
    { x: 68, y: 60 },
    { x: 132, y: 60 },
    { x: 68, y: 118 },
    { x: 132, y: 118 },
    { x: 100, y: 148 },
    { x: 68, y: 178, inverted: true },
    { x: 132, y: 178, inverted: true },
    { x: 68, y: 236, inverted: true },
    { x: 132, y: 236, inverted: true },
  ],
  '10': [
    { x: 68, y: 59 },
    { x: 132, y: 59 },
    { x: 100, y: 89 },
    { x: 68, y: 118 },
    { x: 132, y: 118 },
    { x: 68, y: 178, inverted: true },
    { x: 132, y: 178, inverted: true },
    { x: 100, y: 207, inverted: true },
    { x: 68, y: 237, inverted: true },
    { x: 132, y: 237, inverted: true },
  ],
};

/** The medallion on the ace of spades. */
const ACE_OF_SPADES = `<g transform="translate(100, 148)">
  <path d="M 0,-70 L 50,0 L 0,70 L -50,0 Z" fill="none" stroke="#c79734" stroke-width="1.5" opacity="0.55" />
  <path d="M 0,-54 C -8.5,-38 -45,-9 -45,15 C -45,31 -32,41 -18,41 C -9.5,41 -4,37 -1.5,31 C -2,42 -7,49 -17.5,55 L 17.5,55 C 7,49 2,42 1.5,31 C 4,37 9.5,41 18,41 C 32,41 45,31 45,15 C 45,-9 8.5,-38 0,-54 Z" fill="#14171d" stroke="#c79734" stroke-width="1.8" />
  <path d="M 0,-28 L 21,5 L 0,28 L -21,5 Z" fill="none" stroke="#efd07b" stroke-width="2.1" />
  <path d="M 0,-17 L 12.5,5 L 0,19 L -12.5,5 Z" fill="#c79734" />
  <path d="M 0,-9.5 L 5.8,5 L 0,11.5 L -5.8,5 Z" fill="#14171d" />
  <circle cx="0" cy="4.5" r="2.3" fill="#fff4cc" />
  </g>`;

const FONT = "'Bahnschrift Condensed', 'Arial Narrow', 'Roboto Condensed', 'Segoe UI', sans-serif";

/** The rank and suit in the corner: condensed numerals, so 8 fanned cards can all be read. */
function cornerIndex(rank: Rank, suit: Suit): string {
  const [place, size, spacing] =
    rank === '10'
      ? ['translate(22, 44) scale(0.72, 1.06)', 37, ' letter-spacing="-1"']
      : ['translate(21, 44) scale(0.84, 1.06)', 39, ''];
  return `<g transform="${place}"><text text-anchor="middle" fill="${SUITS[suit].color}" font-family="${FONT}" font-weight="700" font-size="${size}"${spacing}>${rank}</text></g>${suitAt(suit, 21, 66, 1.06)}`;
}

function middle(rank: Rank, suit: Suit): string {
  if (rank === 'J' || rank === 'Q' || rank === 'K') return ''; // a picture of its own, see getCourtArtUrl
  if (rank === 'A') return suit === 'spades' ? ACE_OF_SPADES : suitAt(suit, 100, 148, 3.45);
  return PIP_LAYOUTS[rank].map((pip) => suitAt(suit, pip.x, pip.y, 1.48, pip.inverted)).join('');
}

const made = new Map<string, string>();

/**
 * The drawn face as a picture (200x296, the 78:116 of every card). As shapes in the page, one card is up to
 * 40 elements, and a window with all 32 cards took a slow phone a third of a second to open.
 */
export function cardFaceUrl({ rank, suit }: Pick<Card, 'rank' | 'suit'>): string {
  const key = `${rank}-${suit}`;
  let url = made.get(key);
  if (!url) {
    const corner = cornerIndex(rank, suit);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="296" viewBox="0 0 200 296" direction="ltr"><rect x="1" y="1" width="198" height="294" rx="14" fill="#ffffff" stroke="#d4d0c7" stroke-width="2"/>${corner}<g transform="rotate(180 100 148)">${corner}</g>${middle(rank, suit)}</svg>`;
    made.set(key, (url = `data:image/svg+xml,${encodeURIComponent(svg)}`));
  }
  return url;
}
