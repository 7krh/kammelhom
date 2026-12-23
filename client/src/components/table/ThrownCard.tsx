import React, { useLayoutEffect, useRef } from 'react';
import { Card } from '@kammelhom/engine';
import { Vec, rememberTableCard } from '../../animations/cardMotion';
import { StageRegion } from '../../layout/stageAdapter';
import { PlayingCard } from '../cards/PlayingCard';

export type TablePosition = 'bottom' | 'right' | 'top' | 'left';

/** How long a card is in the air, and when in that time it hits the rug. */
export const THROW_MS = 520;
export const THROW_HIT = 0.62;
export const PICK_UP_MS = 300;

/** Where the viewer's hand begins. Held sideways it stands beside the dock instead of on it. */
export function handTop(region: StageRegion): number {
  const dock = region.mode === 'landscape' ? 0 : region.dockHeight;
  return region.canvasH - dock - region.handCardH + region.handOverlap;
}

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

/** A card thrown on the rug: it rises, drops, skids to its place, and its shadow closes under it. */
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
  const pickedUpRef = useRef(false);
  pickedUpRef.current = Boolean(pickUpTo);
  const height = Math.round((width * 304) / 205);

  useLayoutEffect(() => {
    const dx = from.x - x;
    const dy = from.y - y;
    const spin = (dx > 0 ? 1 : -1) * (70 + Math.abs(scatter(card.id).rot) * 12);
    const timing = { duration: THROW_MS, delay: delayMs, fill: 'backwards' as const };
    const flight = cardRef.current?.animate(
      [
        { opacity: turnsUp ? 0 : 1, transform: `translate(${dx}px, ${dy}px) scale(${fromScale}) rotate(${spin}deg)`, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' },
        { opacity: 1, offset: 0.08 },
        { transform: `translate(${dx * 0.3}px, ${dy * 0.3}px) scale(1.34) rotate(${spin * 0.3}deg)`, offset: 0.42, easing: 'cubic-bezier(0.6, 0, 1, 0.6)' },
        { transform: `translate(${dx * 0.07}px, ${dy * 0.07}px) scale(0.95) rotate(${spin * 0.07}deg)`, offset: THROW_HIT, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' },
        { transform: 'none' },
      ],
      timing
    );
    const shade = shadowRef.current?.animate(
      [
        { opacity: 0, transform: `translate(${dx}px, ${dy + 30}px) scale(${fromScale})`, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' },
        { opacity: 0.3, transform: `translate(${dx * 0.3 + 26}px, ${dy * 0.3 + 74}px) scale(1.14)`, offset: 0.42, easing: 'cubic-bezier(0.6, 0, 1, 0.6)' },
        { opacity: 1, transform: `translate(${dx * 0.07}px, ${dy * 0.07}px) scale(0.98)`, offset: THROW_HIT, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' },
        { opacity: 1, transform: 'none' },
      ],
      timing
    );
    const place = placeRef.current;
    return () => {
      flight?.cancel();
      shade?.cancel();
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
          <PlayingCard card={card} flipOnEnter={turnsUp} faceDown={pickedUp && turnsUp} style={{ width, height }} />
        </div>
      </div>
    </div>
  );
};

/** Dust that jumps off the rug where cards land. */
export const RugPuff: React.FC<{ x: number; y: number; width: number; delayMs: number }> = ({ x, y, width, delayMs }) => (
  <span
    className="rug-puff absolute"
    style={{ left: x - width / 2, top: y - width * 0.3, width, height: width * 0.6, animationDelay: `${delayMs}ms` }}
  />
);
