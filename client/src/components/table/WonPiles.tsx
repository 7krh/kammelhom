import React, { useEffect, useRef } from 'react';
import { ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { isCalm } from '../../animations/useMotion';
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

/** Gives a little when a trick lands on it. */
const Pile: React.FC<{ position: string; count: number; region: StageRegion; at: { x: number; y: number } }> = ({ position, count, region, at }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (isCalm()) return;
    const thump = ref.current?.animate(
      [{ transform: 'none' }, { transform: 'scale(1.3)', offset: 0.35, easing: 'ease-in' }, { transform: 'none' }],
      { duration: 260, easing: 'ease-out' }
    );
    return () => thump?.cancel();
  }, [count]);
  return (
    <div
      ref={ref}
      data-testid={`won-pile-${position}`}
      data-tricks={count}
      className="pointer-events-none absolute z-[12]"
      style={{ left: at.x - region.pileW / 2, top: at.y - region.pileH / 2, width: region.pileW, height: region.pileH }}
    >
      {Array.from({ length: count }, (_, i) => lieOf(i)).map((lie, i) => (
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
};

/** The tricks each player keeps, face down in front of them: one card per trick. */
export const WonPiles: React.FC<WonPilesProps> = ({ won, region, getRelativePosition }) => (
  <>
    {([0, 1, 2, 3] as Seat[]).map((seat) => {
      if (won[seat] === 0) return null;
      const position = getRelativePosition(seat);
      return <Pile key={seat} position={position} count={won[seat]} region={region} at={pilePoint(region, position)} />;
    })}
  </>
);
