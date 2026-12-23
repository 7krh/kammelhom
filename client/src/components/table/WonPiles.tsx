import React from 'react';
import { ClientMatchView, Seat } from '@kammelhom/engine';
import { PILE_CARD_H, PILE_CARD_W, StageRegion, pilePoint } from '../../layout/stageAdapter';
import { CardBack } from '../cards/PlayingCard';

/** How each trick comes to lie on the ones before it: a little turned, and a little higher. */
const LIE = [
  { rot: -4, x: 0, y: 0 },
  { rot: 7, x: 2, y: -2 },
  { rot: -9, x: -2, y: -4 },
  { rot: 3, x: 2, y: -6 },
  { rot: 11, x: -1, y: -8 },
  { rot: -6, x: 1, y: -10 },
  { rot: 5, x: -2, y: -12 },
  { rot: -2, x: 1, y: -14 },
];

/** The nth trick (from 0) on a pile. Cards point at their player, so at the top and bottom they lie across. */
export function lieOf(position: 'bottom' | 'right' | 'top' | 'left', n: number): { rot: number; x: number; y: number } {
  const lie = LIE[Math.min(n, LIE.length - 1)];
  return position === 'top' || position === 'bottom' ? { ...lie, rot: lie.rot + 90 } : lie;
}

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
          {Array.from({ length: won[seat] }, (_, i) => lieOf(position, i)).map((lie, i) => (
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
