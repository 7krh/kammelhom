import React, { useLayoutEffect, useRef } from 'react';
import { Card } from '@kammelhom/engine';
import { SETTLE_MS, isStill } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { CardBack, PlayingCard, lampOn } from '../cards/PlayingCard';

/** How a card lies on the stage: its middle and width in stage px, and its turn in degrees. */
export interface Lie {
  x: number;
  y: number;
  rot: number;
  width: number;
}

/** Everything on the rug becomes one packet, then it goes to the pile. */
export const GATHER_MS = 160;
export const TAKE_MS = 250;

const STEPS = 10;
/** The way of everything thrown: fast off the hand, still moving when it arrives. */
const way = (u: number) => 1.4 * u - 0.4 * u * u;
const timeAt = (part: number) => (1.4 - Math.sqrt(1.96 - 1.6 * part)) / 0.8;

interface OpenCardProps {
  card: Card;
  /** Its number in the hand; 0 lies at the bottom. */
  n: number;
  from: Lie;
  /** Where every card of this hand comes to rest. */
  places: Lie[];
  /** When the packet hits the rug and how long it then slides open; null while it stays in the hand. */
  thrown: { delayMs: number; hitMs: number; openMs: number; lift: number } | null;
  zIndex: number;
  /** Other players' cards turn face up in the air. */
  turnsUp: boolean;
  faceDown?: boolean;
  gather: { pack: Lie; home: Lie } | null;
}

/**
 * One card of a hand that is thrown open. The hand flies as a packet to the place of its first card and hits the rug
 * there; then it is drawn along the fan, and every card stays behind when the packet has passed its place.
 */
export const OpenCard: React.FC<OpenCardProps> = ({ card, n, from, places, thrown, zIndex, turnsUp, faceDown = false, gather }) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const faceRef = useRef<HTMLDivElement | null>(null);
  const backRef = useRef<HTMLDivElement | null>(null);
  const at = places[n];
  const height = Math.round((at.width * 304) / 205);
  const pose = (l: Lie, size = 1) => `translate(${l.x}px, ${l.y}px) rotate(${l.rot}deg) scale(${(l.width / at.width) * size})`;

  useLayoutEffect(() => {
    if (!thrown || isStill()) return;
    const calm = isCalm();
    const { delayMs, hitMs, openMs, lift } = thrown;
    const [first] = places;
    const last = places.length - 1;
    const stops = hitMs + (last > 0 ? openMs * timeAt(n / last) : 0);
    const ms = stops + SETTLE_MS;
    const up: Keyframe[] = [];
    const under: Keyframe[] = [];
    // The packet has a little thickness until it is opened
    const loose = (part: number) => ({ x: -1.5 * n * part, y: -2 * n * part });
    for (let i = 0; i <= STEPS; i++) {
      const u = i / STEPS;
      const p = way(u);
      const high = calm ? 0 : 4 * u * (1 - u);
      const l: Lie = {
        x: from.x + (first.x + loose(1).x - from.x) * p,
        y: from.y + (first.y + loose(1).y - from.y) * p,
        rot: from.rot + (first.rot - from.rot) * p + (calm ? 0 : (from.x > first.x ? 1 : -1) * 16 * high),
        width: from.width + (first.width - from.width) * p,
      };
      const size = (1 + lift * high) * (calm ? 1 : 1 - 0.04 * u ** 6);
      const offset = (u * hitMs) / ms;
      up.push({ transform: pose(l, size), offset });
      // One shadow for the whole packet
      under.push({ opacity: n > 0 || calm ? 0 : Math.min(1, u * 5) * (0.9 - 0.5 * high), transform: pose({ ...l, x: l.x + 30 * high, y: l.y + 48 * high }, size), offset });
    }
    for (let j = 1; j <= n; j++) {
      const l = { ...places[j], x: places[j].x + loose(1 - j / last).x, y: places[j].y + loose(1 - j / last).y };
      const offset = (hitMs + openMs * timeAt(j / last)) / ms;
      up.push({ transform: pose(l, calm ? 1 : 1.03), offset });
      under.push({ opacity: 0.8 * (j / n), transform: pose(l), offset });
    }
    up.push({ transform: pose(at) });
    under.push({ opacity: 1, transform: pose(at) });
    const timing = { duration: ms, delay: delayMs, fill: 'backwards' as const };
    const moves = [cardRef.current?.animate(up, timing), shadowRef.current?.animate(under, timing)];
    return () => moves.forEach((m) => m?.cancel());
    // Thrown once.
  }, []);

  const taken = Boolean(gather);
  useLayoutEffect(() => {
    if (!gather) return;
    const { pack, home } = gather;
    const timing = { duration: GATHER_MS + TAKE_MS, fill: 'forwards' as const };
    const offset = GATHER_MS / timing.duration;
    const travel = 'cubic-bezier(0.45, 0, 0.25, 1)';
    const moves = [
      cardRef.current?.animate([{ transform: pose(at), easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)' }, { transform: pose(pack), offset, easing: travel }, { transform: pose(home) }], timing),
      shadowRef.current?.animate([{ opacity: thrown ? 1 : 0, transform: pose(at) }, { opacity: 0, transform: pose(at) }], { duration: 80, fill: 'forwards' }),
      // The packet turns face down on its way
      faceRef.current?.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(1)', offset, easing: 'ease-in' }, { transform: 'scaleX(0)', offset: offset + 0.18 }, { transform: 'scaleX(0)' }], timing),
      backRef.current?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(0)', offset: offset + 0.18, easing: 'ease-out' }, { transform: 'scaleX(1)', offset: offset + 0.36 }, { transform: 'scaleX(1)' }], timing),
    ];
    return () => moves.forEach((m) => m?.cancel());
  }, [taken]);

  const size = { width: at.width, height, borderRadius: Math.round(at.width * 0.07), ...lampOn(at.rot) };
  const box = { left: -at.width / 2, top: -height / 2, width: at.width, height, zIndex };
  return (
    <>
      <div ref={shadowRef} className="thrown-shadow absolute" style={{ ...box, transform: pose(at), opacity: thrown ? 1 : 0 }} />
      <div ref={cardRef} data-thrown-card={card.id} className="absolute" style={{ ...box, transform: pose(at) }}>
        <div className="card-dealt" style={{ '--deal-delay': `${(thrown?.delayMs ?? 0) + 20}ms` } as React.CSSProperties}>
          <div ref={faceRef}>
            <PlayingCard card={card} flipOnEnter={turnsUp} faceDown={faceDown} style={size} />
          </div>
          {taken && !faceDown && (
            <div ref={backRef} className="absolute inset-0">
              <CardBack style={size} />
            </div>
          )}
        </div>
      </div>
    </>
  );
};
