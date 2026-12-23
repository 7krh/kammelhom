import React from 'react';
import { ClientMatchView, Seat } from '@kammelhom/engine';
import { StageRegion, frontPoint } from '../../layout/stageAdapter';
import { CardBack } from '../cards/PlayingCard';

/** Each trick on a pile shows this much of the one before it, so the pile grows with the amount. */
const PILE_STEP = 9;

/** Where the nth trick (from 0) of a pile lies, from the middle of the pile. Piles grow along the edge of the rug. */
export function lieOf(position: 'bottom' | 'right' | 'top' | 'left', n: number, tricks: number): { x: number; y: number } {
  const off = (n - (tricks - 1) / 2) * PILE_STEP;
  return position === 'top' || position === 'bottom' ? { x: off, y: 0 } : { x: 0, y: off };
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
      const { x, y } = frontPoint(region, position, region.smallW);
      return (
        <div
          key={seat}
          data-testid={`won-pile-${position}`}
          data-tricks={won[seat]}
          className="pointer-events-none absolute z-[12]"
          style={{ left: x - region.smallW / 2, top: y - region.smallH / 2 }}
        >
          {Array.from({ length: won[seat] }, (_, i) => lieOf(position, i, won[seat])).map((lie, i) => (
            <CardBack
              key={i}
              className="absolute transition-transform duration-200 ease-out"
              style={{
                width: region.smallW,
                height: region.smallH,
                borderRadius: 6,
                transform: `translate(${lie.x}px, ${lie.y}px)`,
              }}
            />
          ))}
        </div>
      );
    })}
  </>
);
