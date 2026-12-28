import { Suit } from '@kammelhom/engine';

/** Free on both sides of the hand, so the number of the first card is never cut by the screen. */
const EDGE = 22;
/** Two colours lie this much further apart than two cards of one colour. */
const SUIT_GAP = 1.24;
/** How far each card is turned from the next one (degrees). */
const TURN = 1.9;
/** A raised card pushes its neighbours aside by this part of the space between two cards. */
const PART = 0.55;

export interface FanPlace {
  x: number;
  y: number;
  rot: number;
}

/**
 * Where the cards of a hand lie around the middle of its room (design px): held at one point far below, grouped by
 * colour. The cards next to a `raised` one lean away from it, a raised one stands straighter, and both ends stay.
 */
export function handFan(suits: Suit[], cardW: number, cardH: number, room: number, raised: number[] = []): FanPlace[] {
  const n = suits.length;
  const at = suits.map(() => 0);
  for (let i = 1; i < n; i++) at[i] = at[i - 1] + (suits[i] === suits[i - 1] ? 1 : SUIT_GAP);
  const span = at[n - 1] || 1;
  const turn = ((n - 1) / 2) * TURN;
  const corner = cardW / 2 + (cardH / 2) * Math.sin((turn * Math.PI) / 180);
  const half = Math.min((span / 2) * cardW * (n > 4 ? 0.6 : 0.68), room / 2 - EDGE - corner);
  const step = (2 * half) / span;

  return at.map((a, i) => {
    const u = n > 1 ? (2 * a) / span - 1 : 0;
    const rot = u * turn;
    let push = 0;
    for (const r of raised) {
      if (i > r) push += (PART * (n - 1 - i)) / (n - 1 - r);
      if (i < r) push -= (PART * i) / r / 2;
    }
    const up = raised.includes(i) ? 0.3 : 1;
    return {
      x: u * half + push * step,
      y: Math.abs(u * half) * Math.tan(Math.abs((rot * Math.PI) / 180)) * up,
      rot: rot * up + push * 3,
    };
  });
}

/** The card whose visible part is at `x`. */
export function cardAt(places: FanPlace[], cardW: number, x: number): number {
  return Math.max(0, places.filter((p) => p.x - cardW / 2 <= x).length - 1);
}
