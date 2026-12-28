import React, { useLayoutEffect, useRef } from 'react';
import { Card } from '@kammelhom/engine';
import { Vec, rememberTableCard, throwFrames } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { StageRegion } from '../../layout/stageAdapter';
import { PlayingCard, lampOn } from '../cards/PlayingCard';

export type TablePosition = 'bottom' | 'right' | 'top' | 'left';

/** How long a card is in the air, and when in that time it hits the rug. */
export const THROW_MS = 520;
export const THROW_HIT = 0.62;
export const PICK_UP_MS = 300;

/** Where a player throws from, in stage px. */
export function seatPoint(region: StageRegion, position: TablePosition): Vec {
  if (position === 'bottom') return { x: region.playgroundCenterX, y: region.canvasH - region.dockHeight - 60 };
  if (position === 'top') return { x: region.playgroundCenterX, y: region.topSeatTop + 150 * region.seatScale };
  return { x: position === 'left' ? region.leftSeatLeft : region.rightSeatLeft, y: region.sideSeatY };
}

/** A small, steady untidiness per card, so thrown cards never line up like a printed fan. */
export function scatter(cardId: string): { x: number; y: number; rot: number } {
  let h = 7;
  for (const ch of cardId) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  const part = (n: number) => ((h * n) % 101) / 50 - 1;
  return { x: part(3) * 4, y: part(17) * 6, rot: part(41) * 3.5 };
}

interface ThrownCardProps {
  card: Card;
  /** Where it comes to rest, in stage px. */
  x: number;
  y: number;
  rot: number;
  width: number;
  from: Vec;
  fromScale?: number;
  delayMs: number;
  zIndex: number;
  /** Other players' cards turn face up in the air. */
  turnsUp: boolean;
  /** Set when the card is picked up again, with the place it goes to. */
  pickUpTo?: Vec | null;
}

/** A card thrown on the rug like a played one: it leans back in the air, slaps down, and its shadow closes under it. */
export const ThrownCard: React.FC<ThrownCardProps> = ({
  card,
  x,
  y,
  rot,
  width,
  from,
  fromScale = 0.5,
  delayMs,
  zIndex,
  turnsUp,
  pickUpTo = null,
}) => {
  const placeRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const shadeRef = useRef<HTMLDivElement | null>(null);
  const pickedUpRef = useRef(false);
  pickedUpRef.current = Boolean(pickUpTo);
  const height = Math.round((width * 304) / 205);

  useLayoutEffect(() => {
    const dx = from.x - x;
    const dy = from.y - y;
    const spin = (dx > 0 ? 1 : -1) * (70 + Math.abs(scatter(card.id).rot) * 12);
    const { ms, ...frames } = throwFrames({ x: dx, y: dy }, fromScale, spin, THROW_MS * THROW_HIT, THROW_MS, isCalm(), 0.34);
    if (turnsUp) Object.assign(frames.card[0], { opacity: 0 });
    Object.assign(frames.card[1], { opacity: 1 });
    const timing = { duration: ms, delay: delayMs, fill: 'backwards' as const };
    const flights = [
      cardRef.current?.animate(frames.card, timing),
      shadowRef.current?.animate(frames.shadow, timing),
      shadeRef.current?.animate(frames.shade, timing),
    ];
    const place = placeRef.current;
    return () => {
      flights.forEach((flight) => flight?.cancel());
      // Played from the rug: its trick copy starts here instead of at the seat
      if (place && turnsUp && !pickedUpRef.current) rememberTableCard(card.id, place);
    };
    // Thrown once; moving over for its neighbours is a transition.
  }, []);

  const pickedUp = Boolean(pickUpTo);
  useLayoutEffect(() => {
    if (!pickUpTo) return;
    const options = { duration: PICK_UP_MS, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)', fill: 'forwards' as const };
    const up = cardRef.current?.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 1, offset: 0.75 },
        { opacity: 0, transform: `translate(${pickUpTo.x - x}px, ${pickUpTo.y - y}px) scale(0.45)` },
      ],
      options
    );
    const shade = shadowRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { ...options, duration: 120 });
    return () => {
      up?.cancel();
      shade?.cancel();
    };
  }, [pickedUp]);

  const box = { left: -width / 2, top: -height / 2, width, height };
  return (
    <div
      ref={placeRef}
      data-thrown-card={card.id}
      className="absolute left-0 top-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{ transform: `translate(${x}px, ${y}px)`, zIndex }}
    >
      <div ref={shadowRef} className="absolute left-0 top-0">
        <div className="thrown-shadow absolute" style={{ ...box, rotate: `${rot}deg` }} />
      </div>
      <div ref={cardRef} className="absolute left-0 top-0">
        <div
          className="card-dealt absolute"
          style={{ ...box, rotate: `${rot}deg`, '--deal-delay': `${delayMs + 60}ms` } as React.CSSProperties}
        >
          <PlayingCard card={card} small flipOnEnter={turnsUp} faceDown={pickedUp && turnsUp} style={{ width, height, borderRadius: 8, ...lampOn(rot) }} />
        </div>
        <div ref={shadeRef} className="thrown-shade absolute opacity-0" style={{ ...box, rotate: `${rot}deg` }} />
      </div>
    </div>
  );
};
