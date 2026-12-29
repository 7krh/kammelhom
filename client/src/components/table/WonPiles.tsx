import React from 'react';
import { ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { StageRegion, pilePoint } from '../../layout/stageAdapter';
import { CardBack, lampOn } from '../cards/PlayingCard';

const TURNS = [38, -8, 66, 14, -34, 52, -20, 80];

/** How thick the four cards of a trick are, for a card 1 wide. */
export const THICK = 0.068;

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

/** The cut edges of the four cards and the shadow under them: they fall right and down, however the packet is turned. */
export function cutEdges(cardW: number, rot: number): string {
  const lamp = lampOn(rot) as Record<string, string>;
  const edge = (far: number, color: string, blur = 0, spread = 0) => `${far * Number(lamp['--lx'])}px ${far * Number(lamp['--ly'])}px ${blur}px ${spread}px ${color}`;
  const card = (cardW * THICK) / 4;
  const line = cardW * 0.012;
  return [
    ...[1, 2, 3, 4].flatMap((n) => [edge(card * (n - 0.45), '#e6d3ab'), edge(card * n, '#6d5636')]),
    edge(card * 4, '#17110d', 0, line),
    edge(cardW * 0.12, 'rgba(23, 13, 4, 0.6)', cardW * 0.07),
    edge(cardW * 0.22, 'rgba(23, 13, 4, 0.35)', cardW * 0.2),
  ].join(', ');
}

/** The four cards of a won trick, squared up and face down. */
export const Packet: React.FC<{ cardW: number; cardH: number; rot: number }> = ({ cardW, cardH, rot }) => (
  <CardBack
    className="card-thin"
    style={{ ...lampOn(rot), width: cardW, height: cardH, padding: cardW * 0.04, borderRadius: cardW * 0.075, boxShadow: cutEdges(cardW, rot) }}
  />
);

interface WonPilesProps {
  won: Record<Seat, number>;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => 'bottom' | 'right' | 'top' | 'left';
}

const Pile: React.FC<{ position: string; count: number; region: StageRegion; at: { x: number; y: number } }> = ({ position, count, region, at }) => {
  return (
    <div
      data-testid={`won-pile-${position}`}
      data-tricks={count}
      data-pile={position}
      className="pointer-events-none absolute z-[12]"
      style={{ left: at.x - region.pileW / 2, top: at.y - region.pileH / 2, width: region.pileW, height: region.pileH }}
    >
      {Array.from({ length: count }, (_, i) => lieOf(i)).map((lie, i) => (
        <div key={i} className="absolute" style={{ transform: `translate(${lie.x}px, ${lie.y}px) rotate(${lie.rot}deg)` }}>
          <Packet cardW={region.pileW} cardH={region.pileH} rot={lie.rot} />
        </div>
      ))}
    </div>
  );
};

/** The tricks each player keeps, face down in front of them. */
export const WonPiles: React.FC<WonPilesProps> = ({ won, region, getRelativePosition }) => (
  <>
    {([0, 1, 2, 3] as Seat[]).map((seat) => {
      if (won[seat] === 0) return null;
      const position = getRelativePosition(seat);
      return <Pile key={seat} position={position} count={won[seat]} region={region} at={pilePoint(region, position)} />;
    })}
  </>
);
