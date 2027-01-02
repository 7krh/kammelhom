import type { Card, Rank, Suit } from '@kammelhom/engine';
import { settings } from '../../settings';

/** Each symbol is centred in [-12..12]. tools/art/suit_font.py makes the letters ♠ ♥ ♦ ♣ from the same drawings. */
const SUITS: Record<Suit, { color: string; shape: string }> = {
  spades: {
    color: '#14171d',
    shape: '<path d="M 0,-12 C -2.2,-7.6 -10.8,-3 -10.8,3.2 C -10.8,6.9 -8,9 -5,9 C -3.3,9 -2,8.3 -1.2,7.2 C -1.4,9.2 -2.6,10.8 -4.8,12 L 4.8,12 C 2.6,10.8 1.4,9.2 1.2,7.2 C 2,8.3 3.3,9 5,9 C 8,9 10.8,6.9 10.8,3.2 C 10.8,-3 2.2,-7.6 0,-12 Z"/>',
  },
  hearts: {
    color: '#d51d24',
    shape: '<path d="M 0,11.6 C -2.2,7.8 -11.2,2.6 -11.2,-4 C -11.2,-7.9 -8.5,-10.6 -5.2,-10.6 C -2.7,-10.6 -0.9,-9.2 0,-6.6 C 0.9,-9.2 2.7,-10.6 5.2,-10.6 C 8.5,-10.6 11.2,-7.9 11.2,-4 C 11.2,2.6 2.2,7.8 0,11.6 Z"/>',
  },
  diamonds: {
    color: '#d51d24',
    shape: '<path d="M 0,-12.4 C 2.2,-8.2 5.6,-3.6 9.4,0 C 5.6,3.6 2.2,8.2 0,12.4 C -2.2,8.2 -5.6,3.6 -9.4,0 C -5.6,-3.6 -2.2,-8.2 0,-12.4 Z"/>',
  },
  clubs: {
    color: '#14171d',
    shape:
      '<path d="M -5.3,-6.7 A 5.3 5.3 0 1 1 5.3,-6.7 C 5.3,-4.6 4.2,-3.2 2.6,-1.6 C 3.6,-2.2 4.6,-2.6 6,-2.6 A 5.3 5.3 0 1 1 6,8 C 3.9,8 2.2,7 1.2,5.4 C 1.3,8.6 2.4,10.6 4.8,12 L -4.8,12 C -2.4,10.6 -1.3,8.6 -1.2,5.4 C -2.2,7 -3.9,8 -6,8 A 5.3 5.3 0 1 1 -6,-2.6 C -4.6,-2.6 -3.6,-2.2 -2.6,-1.6 C -4.2,-3.2 -5.3,-4.6 -5.3,-6.7 Z"/>',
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
    { x: 66, y: 66 },
    { x: 134, y: 66 },
    { x: 100, y: 107 },
    { x: 66, y: 148 },
    { x: 134, y: 148 },
    { x: 66, y: 230, inverted: true },
    { x: 134, y: 230, inverted: true },
  ],
  '8': [
    { x: 66, y: 66 },
    { x: 134, y: 66 },
    { x: 100, y: 107 },
    { x: 66, y: 148 },
    { x: 134, y: 148 },
    { x: 100, y: 189, inverted: true },
    { x: 66, y: 230, inverted: true },
    { x: 134, y: 230, inverted: true },
  ],
  '9': [
    { x: 66, y: 60 },
    { x: 134, y: 60 },
    { x: 66, y: 118 },
    { x: 134, y: 118 },
    { x: 100, y: 148 },
    { x: 66, y: 178, inverted: true },
    { x: 134, y: 178, inverted: true },
    { x: 66, y: 236, inverted: true },
    { x: 134, y: 236, inverted: true },
  ],
  '10': [
    { x: 66, y: 59 },
    { x: 134, y: 59 },
    { x: 100, y: 89 },
    { x: 66, y: 118 },
    { x: 134, y: 118 },
    { x: 66, y: 178, inverted: true },
    { x: 134, y: 178, inverted: true },
    { x: 100, y: 207, inverted: true },
    { x: 66, y: 237, inverted: true },
    { x: 134, y: 237, inverted: true },
  ],
};

const [CREAM, BRASS, LINE] = ['#fbf3e0', '#e3ac36', '#17110d'];
/** The side of an ace away from the sun (up left): each colour has one darker flat tone, as on J, Q and K. */
const ACE_SHADE: Record<string, string> = { '#d51d24': '#98151b', '#14171d': '#06070a', [CREAM]: '#cbbb9c', [BRASS]: '#b57c1f' };

/**
 * On an ace the sign is big and woven like the rug: where its band lies, the whole stitches in it, the lines along it (from edge to edge),
 * the teeth above and below, the single stitches, and the side that lies in the shade.
 */
const ACE_WEAVE: Record<Suit, { band: number; row: number[]; lines: string; up: boolean; down: boolean; single: number[]; shade: string }> = {
  spades: {
    band: 15, row: [-51, -25.5, 0, 25.5, 51], lines: 'M-90,-8H90M-90,38H90', up: true, down: false, single: [-42],
    shade: 'M0,-12C2.4,-6.4 8.9,-2.6 8.9,3.1C8.9,6.4 5.6,8.4 1,6.4C1.1,8.4 1.4,10.4 2.4,12H12V-12ZM-11,5C-9.2,8.4 -4.4,8.6 -1,6.2V7.4L-5,10H-11Z',
  },
  hearts: {
    band: -12, row: [-52, -26, 0, 26, 52], lines: 'M-90,-35H90M-90,11H90', up: true, down: true, single: [43],
    shade: 'M6.4,-11C10.2,-9.2 10.3,-3.4 7.7,.6C5.2,4.4 1.5,7.4 0,11.6H12V-12Z',
  },
  diamonds: {
    band: 0, row: [-28.5, 0, 28.5], lines: 'M-90,-23H90M-90,23H90', up: true, down: true, single: [-49, 49],
    shade: 'M0,-12.4C2.3,-7.6 4.6,-3.4 7.2,0C3.9,3.8 1.5,7.8 0,12.4H12V-12.4Z',
  },
  clubs: {
    band: 16, row: [-53, -26.5, 0, 26.5, 53], lines: 'M-90,-7H90M-90,39H-11M11,39H90', up: false, down: false, single: [-42],
    shade: 'M1.8,-12C4.9,-9.8 4.9,-4.6 1.6,-1.2L4,-2.4L6,-6V-12ZM8,-3C10.9,-.2 10.6,5 8.4,6.8C6,7.3 3.4,7.1 1.6,6.8L1,4.6C1,7.8 1.4,10.4 2.4,12H12V-3ZM-11,5C-10,6.6 -9.2,6.8 -8.4,6.8C-6,7.3 -3.4,7.1 -1.4,6.8L-5,9H-11Z',
  },
};

function ace(suit: Suit): string {
  const { shape, color } = SUITS[suit];
  const { band, row, lines, up, down, single, shade } = ACE_WEAVE[suit];
  const cloth = (tone: (c: string) => string) => {
    const diamond = (x: number, y: number, r: number, fill: string) =>
      `<path d="M${x},${y - r * 1.2}l${r},${r * 1.2}l${-r},${r * 1.2}l${-r},${-r * 1.2}Z" fill="${tone(fill)}"/>`;
    const stitch = (x: number, y: number, r: number, fill: string) => diamond(x, y, r, fill) + diamond(x, y, r / 2, color);
    const teeth = (side: 1 | -1) => [-4, -3, -2, -1, 0, 1, 2, 3].map((i) => `M${i * 19},${band + side * 29}h19l-9.5,${side * 12}Z`).join('');
    return (
      `<g fill="${tone(color)}">${shape}</g><g transform="scale(${1 / 6.2})"><path d="${lines}" stroke="${tone(CREAM)}" stroke-width="4"/>` +
      `<path d="${up ? teeth(-1) : ''}${down ? teeth(1) : ''}" fill="${tone(CREAM)}"/>` +
      row.map((x) => stitch(x, band, 11, x ? CREAM : BRASS)).join('') +
      single.map((y) => stitch(0, y, 9.5, BRASS)).join('') +
      '</g>'
    );
  };
  return `<clipPath id="sign">${shape}</clipPath><mask id="shade"><path d="${shade}" fill="#fff"/></mask><g transform="translate(100, 148) scale(6.2)">
    <g fill="${LINE}" stroke="${LINE}" stroke-width="1.3" stroke-linejoin="round">${shape}</g>
    <g clip-path="url(#sign)">${cloth((c) => c)}<g mask="url(#shade)">${cloth((c) => ACE_SHADE[c])}</g></g></g>`;
}

/**
 * Our own numbers, 36 high and 23 wide (10 is 33): a font of the device would look different on every phone.
 * `line` is drawn with a thick pen, `fill` is a plain shape.
 */
const NUMBERS: Record<Rank, { line?: string; fill?: string }> = {
  '7': { fill: 'M0,0H23V6.4L12.6,36H5.2L15.4,6.6H5.8V11.5H0Z' },
  '8': { line: 'M11.5,3.2C16,3.2 18.7,5.6 18.7,9.6C18.7,13.8 16,16.4 11.5,16.4C7,16.4 4.3,13.8 4.3,9.6C4.3,5.6 7,3.2 11.5,3.2ZM11.5,16.4C16.8,16.4 19.8,19.6 19.8,24.4C19.8,29.6 16.8,32.8 11.5,32.8C6.2,32.8 3.2,29.6 3.2,24.4C3.2,19.6 6.2,16.4 11.5,16.4Z' },
  '9': { line: 'M19.8,12C19.8,6.4 16.8,3.2 11.5,3.2C6.2,3.2 3.2,6.4 3.2,11.8C3.2,17.2 6.2,20.2 11.2,20.2C16.2,20.2 19.8,17 19.8,12V24.2C19.8,29.8 16.8,32.8 11.5,32.8C6.8,32.8 4,30.6 3.3,26.2' },
  '10': { fill: 'M4.6,0H10.6V36H4.2V8.4L0,10.4V3.6Z', line: 'M23.8,3.2C28,3.2 30.2,5.8 30.2,10.6V25.4C30.2,30.2 28,32.8 23.8,32.8C19.6,32.8 17.4,30.2 17.4,25.4V10.6C17.4,5.8 19.6,3.2 23.8,3.2Z' },
  J: { line: 'M8.6,3.2H19.4V24.4C19.4,29.9 16.6,32.8 11.4,32.8C6.2,32.8 3.4,29.9 3.4,24.4V21.6' },
  Q: { line: 'M11.5,3.2C16.8,3.2 19.8,6.4 19.8,12V24C19.8,29.6 16.8,32.8 11.5,32.8C6.2,32.8 3.2,29.6 3.2,24V12C3.2,6.4 6.2,3.2 11.5,3.2Z', fill: 'M9.6,25L14.6,21.2L24.2,33.4L19.2,37.2Z' },
  K: { fill: 'M0,0H6.4V14.6L14.6,0H22.2L13.6,14.8L23.4,36H16L9.4,21.4L6.4,26.4V36H0Z' },
  A: { fill: 'M7.8,0H15.6L23.8,36H17L15.5,28.4H7.9L6.4,36H-0.4ZM11.7,8.4L9.1,22.4H14.3Z' },
};

const numberAt = (rank: Rank, suit: Suit, x: number, y: number, scale: number) => {
  const { line, fill } = NUMBERS[rank];
  const { color } = SUITS[suit];
  return `<g transform="translate(${x}, ${y}) scale(${scale})">${fill ? `<path d="${fill}" fill="${color}" fill-rule="evenodd"/>` : ''}${line ? `<path d="${line}" fill="none" stroke="${color}" stroke-width="6.4"/>` : ''}</g>`;
};

/** The rank and suit in the corner, big enough to read when 8 cards are fanned on a phone. */
const cornerIndex = (rank: Rank, suit: Suit) => numberAt(rank, suit, 8.5, 10, 0.96) + suitAt(suit, 19.5, 63, 1.12);

/** The classic aces: one large plain sign, and a medallion on the ace of spades. */
const ACE_OF_SPADES = `<g transform="translate(100, 148)"><path d="M0,-54C-8.5,-38-45,-9-45,15C-45,31-32,41-18,41C-9.5,41-4,37-1.5,31C-2,42-7,49-17.5,55H17.5C7,49 2,42 1.5,31C4,37 9.5,41 18,41C32,41 45,31 45,15C45,-9 8.5,-38 0,-54Z" fill="#14171d" stroke="#14171d" stroke-width="5" stroke-linejoin="round"/><path d="M0,-28L21,5L0,28L-21,5Z" fill="none" stroke="#fbf3e0" stroke-width="2.4"/><path d="M0,-16L12.5,5L0,19L-12.5,5Z" fill="#e3ac36"/><path d="M0,-7L5.8,5L0,11.5L-5.8,5Z" fill="#14171d"/></g>`;

const classic = () => settings().cardFaces === 'classic';

function middle(rank: Rank, suit: Suit): string {
  if (rank === 'J' || rank === 'Q' || rank === 'K') return ''; // a picture of its own, see getCourtArtUrl
  if (rank === 'A') return !classic() ? ace(suit) : suit === 'spades' ? ACE_OF_SPADES : suitAt(suit, 100, 148, 3.9);
  return PIP_LAYOUTS[rank].map((pip) => suitAt(suit, pip.x, pip.y, 1.64, pip.inverted)).join('');
}

const made = new Map<string, string>();

/** Only the number and the sign, side by side (64x62): a hand that is shown beside its player. */
export function cardTipUrl({ rank, suit }: Pick<Card, 'rank' | 'suit'>): string {
  const key = `${rank}-${suit}-tip`;
  let url = made.get(key);
  if (!url) {
    const drawing = rank === '10' ? numberAt(rank, suit, 4, 13, 1) + suitAt(suit, 49, 32, 0.98) : numberAt(rank, suit, 6, 11, 1.12) + suitAt(suit, 47, 32, 1.12);
    made.set(key, (url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="62">${drawing}</svg>`)}`));
  }
  return url;
}

/**
 * The drawn face as a picture (200x296, the 78:116 of every card). As shapes in the page, one card is up to
 * 40 elements, and a window with all 32 cards took a slow phone a third of a second to open.
 */
export function cardFaceUrl({ rank, suit }: Pick<Card, 'rank' | 'suit'>): string {
  const key = rank === 'A' ? `${rank}-${suit}-${settings().cardFaces}` : `${rank}-${suit}`;
  let url = made.get(key);
  if (!url) {
    const corner = cornerIndex(rank, suit);
    const drawing = `${corner}<g transform="rotate(180 100 148)">${corner}</g>${middle(rank, suit)}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="296" viewBox="0 0 200 296" direction="ltr">${drawing}</svg>`;
    made.set(key, (url = `data:image/svg+xml,${encodeURIComponent(svg)}`));
  }
  return url;
}
