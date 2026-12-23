import React from 'react';
import { ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { StageRegion, pilePoint } from '../../layout/stageAdapter';
import { CardBack } from '../cards/PlayingCard';

const TURNS = [38, -8, 66, 14, -34, 52, -20, 80];

/** How the nth trick (from 0) lies on a pile: dropped on the ones before it, each turned its own way. */
export function lieOf(n: number): { x: number; y: number; rot: number } {
  return { x: ((n * 5) % 7) - 3, y: ((n * 3) % 7) - 3, rot: TURNS[n % TURNS.length] };
}

/** Tricks lying with each seat: the winner's partner keeps them. One still lying on the table is not on a pile yet. */
export function tricksWon(match: ClientMatchView, trickOnTable: boolean): Record<Seat, number> {
  const won: Record<Seat, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  const tricks = match.round?.completedTricks ?? [];
  for (const trick of trickOnTable ? tricks.slice(0, -1) : tricks) won[partnerOf(trick.winnerSeat)]++;
  return won;
}

interface WonPilesProps {
  won: Record<Seat, number>;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => 'bottom' | 'right' | 'top' | 'left';
}

/** The tricks each player keeps, face down in front of them: one card per trick. */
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
          style={{ left: x - region.pileW / 2, top: y - region.pileH / 2 }}
        >
          {Array.from({ length: won[seat] }, (_, i) => lieOf(i)).map((lie, i) => (
            <CardBack
              key={i}
              className="absolute"
              style={{
                width: region.pileW,
                height: region.pileH,
                borderRadius: 5,
                transform: `translate(${lie.x}px, ${lie.y}px) rotate(${lie.rot}deg)`,
              }}
            />
          ))}
        </div>
      );
    })}
  </>
);
