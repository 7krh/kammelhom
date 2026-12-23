import React from 'react';
import { ClientMatchView, Seat } from '@kammelhom/engine';
import { PILE_CARD_H, PILE_CARD_W, StageRegion, pilePoint } from '../../layout/stageAdapter';
import { CardBack } from '../cards/PlayingCard';

/** How each trick comes to lie on the ones before it: turned, and a little off the middle. */
export const LIE = [
  { rot: 64, x: 0, y: 0 },
  { rot: 98, x: 3, y: -4 },
  { rot: 40, x: -4, y: -3 },
  { rot: 82, x: 4, y: -8 },
  { rot: 118, x: -2, y: -9 },
  { rot: 56, x: 2, y: -13 },
  { rot: 92, x: -4, y: -15 },
  { rot: 74, x: 1, y: -18 },
];

/** Tricks taken by each seat. One still lying on the table is not on a pile yet. */
export function tricksWon(match: ClientMatchView, trickOnTable: boolean): Record<Seat, number> {
  const won: Record<Seat, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  const tricks = match.round?.completedTricks ?? [];
  for (const trick of trickOnTable ? tricks.slice(0, -1) : tricks) won[trick.winnerSeat]++;
  return won;
}

interface WonPilesProps {
  won: Record<Seat, number>;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => 'bottom' | 'right' | 'top' | 'left';
}

/** The tricks each player has taken, face down in front of them: one card per trick. */
export const WonPiles: React.FC<WonPilesProps> = ({ won, region, getRelativePosition }) => (
  <>
    {([0, 1, 2, 3] as Seat[]).map((seat) => {
      if (won[seat] === 0) return null;
      const position = getRelativePosition(seat);
      const { x, y } = pilePoint(region, position);
      return (
        <div
          key={seat}
          data-testid={`won-pile-${position}`}
          data-tricks={won[seat]}
          className="pointer-events-none absolute z-[12]"
          style={{ left: x - PILE_CARD_W / 2, top: y - PILE_CARD_H / 2 }}
        >
          {LIE.slice(0, won[seat]).map((lie, i) => (
            <CardBack
              key={i}
              className="absolute"
              style={{
                width: PILE_CARD_W,
                height: PILE_CARD_H,
                transform: `translate(${lie.x}px, ${lie.y}px) rotate(${lie.rot}deg)`,
              }}
            />
          ))}
        </div>
      );
    })}
  </>
);
