import React, { useEffect, useRef } from 'react';
import { ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { isStill } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { StageRegion, pilePoint } from '../../layout/stageAdapter';
import { CardBack } from '../cards/PlayingCard';
import { PICK_UP_MS } from './ThrownCard';

const NUDGE = [-2, 2.5, 1.5, -3, 2.5, -1.5, -2.5, 2];

/** How thick the four cards of a trick are, for a card 1 wide. */
const THICK = 0.068;

/** How the nth trick (from 0) lies on a pile `width` wide: on top of the ones before it, every second one across. */
export function lieOf(n: number, width: number): { x: number; y: number; rot: number } {
  return {
    x: ((n * 5) % 7) - 3,
    y: ((n * 3) % 5) - 2 - n * THICK * width,
    rot: (n % 2) * 90 + NUDGE[n % NUDGE.length],
  };
}

/** Tricks lying with each seat: the winner's partner keeps them. One still lying on the table is not on a pile yet. */
export function tricksWon(match: ClientMatchView, trickOnTable: boolean): Record<Seat, number> {
  const won: Record<Seat, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  const tricks = match.round?.completedTricks ?? [];
  for (const trick of trickOnTable ? tricks.slice(0, -1) : tricks) won[partnerOf(trick.winnerSeat)]++;
  return won;
}

/** The four cards of a won trick, squared up and face down. Their cut edges face down the screen, however they are turned. */
export const Packet: React.FC<{ cardW: number; cardH: number; rot: number }> = ({ cardW, cardH, rot }) => {
  const a = (rot * Math.PI) / 180;
  const edge = (y: number, color: string, blur = 0) => `${y * Math.sin(a)}px ${y * Math.cos(a)}px ${blur}px ${color}`;
  const card = (cardW * THICK) / 4;
  return (
    <CardBack
      style={{
        width: cardW,
        height: cardH,
        borderWidth: cardW * 0.04,
        borderRadius: cardW * 0.075,
        boxShadow: [
          ...[1, 2, 3, 4].flatMap((n) => [edge(card * (n - 0.45), '#e6d3ab'), edge(card * n, n === 4 ? '#17110d' : '#6d5636')]),
          edge(cardW * 0.11, 'rgba(23, 13, 4, 0.55)', cardW * 0.07),
        ].join(', '),
      }}
    />
  );
};

interface WonPilesProps {
  won: Record<Seat, number>;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => 'bottom' | 'right' | 'top' | 'left';
}

const Pile: React.FC<{ position: string; count: number; region: StageRegion; at: { x: number; y: number } }> = ({ position, count, region, at }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const before = useRef(isStill() ? count : 0);
  // One trick has just landed by itself. After a سوا several come together: they drop as its cards arrive
  useEffect(() => {
    const from = before.current;
    before.current = count;
    if (count - from < 2 || isCalm()) return;
    const drops = [...(ref.current?.children ?? [])].slice(from).map((packet, i) =>
      packet.animate([{ opacity: 0, translate: '0 -40px' }, { opacity: 1, offset: 0.4 }, { translate: '0 0' }], {
        duration: 150,
        delay: PICK_UP_MS / 2 + i * 40,
        easing: 'cubic-bezier(0.6, 0, 1, 0.6)',
        fill: 'backwards',
      })
    );
    return () => drops.forEach((drop) => drop.cancel());
  }, [count]);
  const scale = region.pileW / region.cardW;
  const chip = region.mode === 'phone' ? 56 : 42;
  // Away from the played cards below; the upper outer corners are behind the side players' cards
  const side = position === 'bottom' || position === 'top' ? 1 : -1;
  return (
    <>
      <div
        ref={ref}
        data-testid={`won-pile-${position}`}
        data-tricks={count}
        className="pointer-events-none absolute z-[12]"
        style={{ left: at.x, top: at.y }}
      >
        {Array.from({ length: count }, (_, i) => lieOf(i, region.pileW)).map((lie, i) => (
          <div
            key={i}
            className="absolute"
            style={{
              left: -region.cardW / 2,
              top: -region.cardH / 2,
              transform: `translate(${lie.x}px, ${lie.y}px) rotate(${lie.rot}deg) scale(${scale})`,
            }}
          >
            <Packet cardW={region.cardW} cardH={region.cardH} rot={lie.rot} />
          </div>
        ))}
      </div>
      {/* How many, in the colours of the score: ours yellow, theirs cream. Above the trick that flies in */}
      <span
        className="pointer-events-none absolute z-[21] flex items-center justify-center rounded-full border-[3px] border-[var(--line)] font-bold leading-none text-[#2a211a] tabular-nums"
        style={{
          width: chip,
          height: chip,
          left: at.x + (side * region.pileH) / 2 - chip / 2,
          top: at.y + region.pileW / 2 - chip / 2,
          fontSize: chip * 0.64,
          background: position === 'bottom' || position === 'top' ? '#e3ac36' : '#f8ebcf',
        }}
      >
        {count}
      </span>
    </>
  );
};

/** The tricks each player keeps, face down on the rug's corner at their right hand. They lie crossed, so they can be counted. */
export const WonPiles: React.FC<WonPilesProps> = ({ won, region, getRelativePosition }) => (
  <>
    {([0, 1, 2, 3] as Seat[]).map((seat) => {
      if (won[seat] === 0) return null;
      const position = getRelativePosition(seat);
      return <Pile key={seat} position={position} count={won[seat]} region={region} at={pilePoint(region, position)} />;
    })}
  </>
);
