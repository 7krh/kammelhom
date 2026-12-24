import { unpackCards, type Card, type ReplayRound, type Seat } from '@kammelhom/engine';

/** What the table shows after so many steps. Step 0 is the deal, then every bid, then every card. */
export interface Moment {
  /** The last thing each seat said. Empty once cards are played. */
  said: Partial<Record<Seat, ReplayRound['bids'][number]>>;
  played: Set<string>;
  /** On the table. A full trick stays until the next card. */
  trick: { seat: Seat; card: Card }[];
  wonBy?: Seat;
  /** Tricks each side has. */
  won: [us: number, them: number];
  turn?: Seat;
}

const cardsPlayed = (r: ReplayRound) => r.tricks.reduce((sum, t) => sum + t.cards.length / 2, 0);
export const stepsOf = (r: ReplayRound): number => r.bids.length + cardsPlayed(r);

export function momentAt(r: ReplayRound, step: number): Moment {
  const now: Moment = { said: {}, played: new Set(), trick: [], won: [0, 0] };
  const bids = r.bids.slice(0, step);
  let left = step - r.bids.length;
  if (left <= 0) {
    for (const b of bids) now.said[b.seat] = b;
    now.turn = r.bids[step]?.seat;
    return now;
  }
  for (const t of r.tricks) {
    if (left <= 0) break;
    const cards = unpackCards(t.cards).slice(0, left);
    now.trick = cards.map((card, i) => ({ seat: ((t.lead + i) % 4) as Seat, card }));
    for (const c of cards) now.played.add(c.id);
    now.wonBy = cards.length === 4 ? t.won : undefined;
    if (now.wonBy !== undefined) now.won[now.wonBy % 2]++;
    left -= cards.length;
  }
  return now;
}

/** Where a seat is drawn: 0 below, 1 right, 2 above, 3 left. */
export const placeOf = (seat: Seat, below: Seat): Seat => ((seat - below + 4) % 4) as Seat;
