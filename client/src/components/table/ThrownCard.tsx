import React, { useLayoutEffect, useRef } from 'react';
import { Card } from '@kammelhom/engine';
import { Vec, gatherFrames, rememberTableCard, throwFrames, turn } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { StageRegion } from '../../layout/stageAdapter';
import { CardBack, PlayingCard, lampOn } from '../cards/PlayingCard';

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
  /** How it is turned in the hand it leaves. Given, it is seen there until it goes. */
  fromRot?: number;
  /** How far to the side it swings on the way, around the face it was held behind. */
  swing?: number;
  delayMs: number;
  zIndex: number;
  /** Other players' cards turn face up in the air. */
  turnsUp: boolean;
  /** Set when the card is picked up again, with the place it goes to. */
  pickUpTo?: Vec | null;
  /** The same for a card that lands on a pile of won tricks at the end of PICK_UP_MS, from `start` on. */
  pile?: PilePlace | null;
}

export interface PilePlace extends Vec {
  rot: number;
  width: number;
  start: number;
  /** One shadow is enough for a hand that flies together. */
  shadow: boolean;
}

/** Flies a card and its shadow, lying at `at`, to the pile. Returns how to call it off. */
export function flyToPile(card: Element | null, shadow: Element | null, at: Vec & { rot: number; width: number }, pile: PilePlace): () => void {
  const to = { x: pile.x - at.x, y: pile.y - at.y, turn: turn(pile.rot - at.rot), scale: pile.width / at.width };
  const frames = gatherFrames(to, pile.start, PICK_UP_MS, isCalm());
  const flights = [
    card?.animate(frames.card, { duration: PICK_UP_MS, fill: 'forwards' }),
    shadow?.animate(pile.shadow ? frames.shadow : [{ opacity: 1 }, { opacity: 0 }], { duration: pile.shadow ? PICK_UP_MS : 120, fill: 'forwards' }),
  ];
  return () => flights.forEach((flight) => flight?.cancel());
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
  fromRot,
  swing = 0,
  delayMs,
  zIndex,
  turnsUp,
  pickUpTo = null,
  pile = null,
}) => {
  const placeRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const shadeRef = useRef<HTMLDivElement | null>(null);
  const pickedUpRef = useRef(false);
  const pickedUp = Boolean(pickUpTo || pile);
  pickedUpRef.current = pickedUp;
  const height = Math.round((width * 304) / 205);

  useLayoutEffect(() => {
    const dx = from.x - x;
    const dy = from.y - y;
    const spin = fromRot === undefined ? (dx > 0 ? 1 : -1) * (70 + Math.abs(scatter(card.id).rot) * 12) : turn(fromRot - rot);
    const { ms, ...frames } = throwFrames({ x: dx, y: dy }, fromScale, spin, THROW_MS * THROW_HIT, THROW_MS, isCalm(), 0.34, { far: 45, dark: 0.4 });
    if (swing) {
      for (const frame of [...frames.card, ...frames.shadow]) {
        const u = Math.min(1, Number(frame.offset) / THROW_HIT);
        frame.transform = `translate(${swing * 4 * u * (1 - u)}px, 0px) ${frame.transform}`;
      }
    }
    if (fromRot !== undefined) Object.assign(frames.shadow[0], { opacity: 0.6 });
    else if (turnsUp) Object.assign(frames.card[0], { opacity: 0 });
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

  useLayoutEffect(() => {
    if (pile) return flyToPile(cardRef.current, shadowRef.current, { x, y, rot, width }, pile);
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
        <div className={`thrown-shadow absolute ${pile ? 'shadow-turns' : ''}`} style={{ ...box, rotate: `${rot}deg` }} />
      </div>
      <div ref={cardRef} className="absolute left-0 top-0">
        <div
          className={`card-dealt absolute ${fromRot === undefined ? '' : 'card-from-hand'}`}
          style={{ ...box, rotate: `${rot}deg`, '--deal-delay': `${delayMs + (fromRot === undefined ? 60 : 0)}ms` } as React.CSSProperties}
        >
          <PlayingCard card={card} small flipOnEnter={turnsUp} faceDown={pickedUp && (turnsUp || Boolean(pile))} style={{ width, height, borderRadius: 8, ...lampOn(rot) }} />
          {/* The viewer's own leaves with the face it had in the hand */}
          {!turnsUp && fromRot !== undefined && (
            <div className="hand-face-goes absolute inset-0 z-10" style={{ animationDelay: `${delayMs}ms` }}>
              <PlayingCard card={card} style={{ width, height, borderRadius: 8, ...lampOn(rot) }} />
            </div>
          )}
          {/* Until it goes: a back in a 3D layer is drawn soft */}
          {turnsUp && fromRot !== undefined && (
            <CardBack
              className="pack-layer absolute inset-0 z-10"
              style={{ width, height, borderRadius: 6 / fromScale, padding: 3 / fromScale, animationDelay: `${delayMs}ms` }}
            />
          )}
        </div>
        <div ref={shadeRef} className="thrown-shade absolute opacity-0" style={{ ...box, rotate: `${rot}deg` }} />
      </div>
    </div>
  );
};
