import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, ClientMatchView, Project, Seat } from '@kammelhom/engine';
import { SETTLE_MS, SUN, isStill, rememberTableCard, throwFrames } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { FAN_RADIUS, StageRegion, fanPoint } from '../../layout/stageAdapter';
import { PlayingCard, lampOn } from '../cards/PlayingCard';
import { PICK_UP_MS, THROW_HIT, THROW_MS, TablePosition, scatter, seatPoint } from './ThrownCard';

/** A project stays this long, or until a moment after the second trick is taken. */
const SHOW_MS = 4000;
const AFTER_TRICK_MS = 1000;

/** The closed packet hits the rug, then a hand spreads it open. */
const HIT_MS = THROW_MS * THROW_HIT;
const SPREAD_MS = 240;
const TRAVEL = 'cubic-bezier(0.45, 0, 0.25, 1)';

/** One card of the packet. It turns around the middle of the fan, so it always slides along the same curve. */
const ProjectCard: React.FC<{
  card: Card;
  width: number;
  /** How the fan turns this card: closed in the packet, and at its place. */
  closed: number;
  rot: number;
  radius: number;
  middle: { x: number; y: number };
  zIndex: number;
  turnsUp: boolean;
  leaving: boolean;
}> = ({ card, width, closed, rot, radius, middle, zIndex, turnsUp, leaving }) => {
  const placeRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const shadeRef = useRef<HTMLDivElement | null>(null);
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;
  const height = Math.round((width * 304) / 205);
  const box = { left: -width / 2, top: -height / 2, width, height };
  const turned = (deg: number) => `translate(${middle.x}px, ${middle.y}px) rotate(${deg}deg) translateY(${-radius}px)`;

  useLayoutEffect(() => {
    const place = placeRef.current;
    const timing = { duration: SPREAD_MS, delay: HIT_MS, easing: TRAVEL, fill: 'backwards' as const };
    const moves = isStill()
      ? []
      : [
          place?.animate([{ transform: turned(closed) }, { transform: turned(rot) }], timing),
          shadowRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], timing),
          shadeRef.current?.animate(throwFrames({ x: 0, y: 1 }, 1, 0, HIT_MS, HIT_MS + SETTLE_MS, isCalm()).shade, HIT_MS + SETTLE_MS),
        ];
    return () => {
      moves.forEach((move) => move?.cancel());
      // Played from the rug: its trick copy starts here instead of at the seat
      if (place && turnsUp && !leavingRef.current) rememberTableCard(card.id, place);
    };
    // Thrown once; moving over for its neighbours is a transition.
  }, []);

  useLayoutEffect(() => {
    if (!leaving) return;
    const close = placeRef.current?.animate([{ transform: turned(rot) }, { transform: turned(closed) }], { duration: PICK_UP_MS * 0.6, easing: TRAVEL, fill: 'forwards' });
    const fade = shadowRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PICK_UP_MS * 0.6, easing: 'ease-in', fill: 'forwards' });
    return () => {
      close?.cancel();
      fade?.cancel();
    };
  }, [leaving]);

  // The sun stays where it is, however the card is turned
  const a = (-rot * Math.PI) / 180;
  const away = (far: number) =>
    `${far * (SUN.x * Math.cos(a) - SUN.y * Math.sin(a))}px ${far * (SUN.x * Math.sin(a) + SUN.y * Math.cos(a))}px`;
  return (
    <div
      ref={placeRef}
      data-thrown-card={card.id}
      className="absolute left-0 top-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{ transform: turned(rot), zIndex }}
    >
      <div ref={shadowRef} className="absolute left-0 top-0">
        <div className="thrown-shadow absolute" style={{ ...box, translate: away(7.8), '--far': away(11.4) } as React.CSSProperties} />
      </div>
      <div className="card-dealt absolute" style={box}>
        <PlayingCard card={card} small flipOnEnter={turnsUp} faceDown={leaving && turnsUp} style={{ width, height, borderRadius: 8, ...lampOn(rot) }} />
      </div>
      <div ref={shadeRef} className="thrown-shade absolute opacity-0" style={box} />
    </div>
  );
};

const SeatProjects: React.FC<{
  region: StageRegion;
  position: TablePosition;
  projects: Project[];
  played: Set<string>;
  secondTrickTaken: boolean;
}> = ({ region, position, projects, played, secondTrickTaken }) => {
  const [stage, setStage] = useState<'shown' | 'leaving' | 'gone'>('shown');

  useEffect(() => {
    const id = window.setTimeout(() => setStage((s) => (s === 'shown' ? 'leaving' : s)), SHOW_MS);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!secondTrickTaken) return;
    const id = window.setTimeout(() => setStage((s) => (s === 'shown' ? 'leaving' : s)), AFTER_TRICK_MS);
    return () => window.clearTimeout(id);
  }, [secondTrickTaken]);
  useEffect(() => {
    if (stage !== 'leaving') return;
    const id = window.setTimeout(() => setStage('gone'), PICK_UP_MS);
    return () => window.clearTimeout(id);
  }, [stage]);

  const packetRef = useRef<HTMLDivElement | null>(null);
  const packetShadowRef = useRef<HTMLDivElement | null>(null);
  const from = seatPoint(region, position);
  // The packet comes down in the middle of the fan
  const hit = fanPoint(region, position, 0, 1);
  const radius = FAN_RADIUS * region.seatScale;
  const face = (hit.rot * Math.PI) / 180;
  const middle = { x: -radius * Math.sin(face), y: radius * Math.cos(face) };
  const own = position === 'bottom';
  const back = { x: from.x - hit.x, y: from.y - hit.y };

  useLayoutEffect(() => {
    if (isStill()) return;
    const { ms, ...frames } = throwFrames(back, own ? 1 : 0.5, position === 'left' ? -30 : 30, HIT_MS, HIT_MS + SETTLE_MS, isCalm(), 0.34);
    if (!own) Object.assign(frames.card[0], { opacity: 0 });
    Object.assign(frames.card[1], { opacity: 1 });
    const flights = [
      packetRef.current?.animate(frames.card, ms),
      packetShadowRef.current?.animate(frames.shadow, ms),
      // Once it is spread, every card has its own shadow
      packetShadowRef.current?.firstElementChild?.animate([{ opacity: 1 }, { opacity: 1, offset: HIT_MS / (HIT_MS + SPREAD_MS) }, { opacity: 0 }], HIT_MS + SPREAD_MS),
    ];
    return () => flights.forEach((flight) => flight?.cancel());
    // Thrown once
  }, []);

  useLayoutEffect(() => {
    if (stage !== 'leaving') return;
    const start = 0.35;
    const up = packetRef.current?.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 1, transform: 'none', offset: start, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)' },
        { opacity: 1, transform: `translate(${back.x * 0.7}px, ${back.y * 0.7}px) scale(0.62)`, offset: 0.88 },
        { opacity: 0, transform: `translate(${back.x}px, ${back.y}px) scale(0.45)` },
      ],
      { duration: PICK_UP_MS, fill: 'forwards' }
    );
    return () => up?.cancel();
  }, [stage]);

  if (stage === 'gone') return null;

  // Only what is still in the hand: 9-8-7 with the 9 and 8 gone is a lone 7
  const groups = projects
    .map((project) => project.cards.filter((c) => !played.has(c.id)))
    .filter((cards) => cards.length > 0);
  // One fan for everything, with an empty place between two projects
  const held = groups.flatMap((cards, g) => (g === 0 ? cards : [null, ...cards]));
  const width = region.fanW;
  const height = Math.round((width * 304) / 205);

  return (
    <div dir="ltr" data-testid={`revealed-projects-${position}`} className="pointer-events-none absolute left-0 top-0 z-[22]">
      <div ref={packetShadowRef} className="absolute" style={{ left: hit.x, top: hit.y }}>
        <div className="absolute" style={{ opacity: 0 }}>
          <div className="thrown-shadow absolute" style={{ left: -width / 2, top: -height / 2, width, height, rotate: `${hit.rot}deg` }} />
        </div>
      </div>
      <div ref={packetRef} className="card-thrown project-cards absolute" style={{ left: hit.x, top: hit.y }}>
        {held.map((card, i) => {
          if (!card) return null;
          return (
            <ProjectCard
              key={card.id}
              card={card}
              width={width}
              closed={hit.rot + (i - (held.length - 1) / 2) * 2 + scatter(card.id).rot * 0.4}
              rot={fanPoint(region, position, i, held.length).rot}
              radius={radius}
              middle={middle}
              zIndex={i}
              turnsUp={!own}
              leaving={stage === 'leaving'}
            />
          );
        })}
      </div>
    </div>
  );
};

interface ProjectThrowsProps {
  match: ClientMatchView;
  region: StageRegion;
  /** The finished trick is still lying on the table. */
  trickOnTable: boolean;
  getRelativePosition: (seat: Seat) => TablePosition;
}

/** Winning projects, thrown on the rug by each player with their second card. */
export const ProjectThrows: React.FC<ProjectThrowsProps> = ({ match, region, trickOnTable, getRelativePosition }) => {
  const { round } = match;
  if (!round || match.phase !== 'playing') return null;
  const played = new Set(
    [...round.completedTricks.flatMap((trick) => trick.plays), ...round.currentTrick].map((p) => p.card.id)
  );
  return (
    <>
      {([0, 1, 2, 3] as Seat[]).map((seat) => {
        const projects = round.placedProjectsBySeat[seat];
        if (!projects?.length) return null;
        return (
          <SeatProjects
            key={`${match.roomId}-${round.dealNumber}-${seat}`}
            region={region}
            position={getRelativePosition(seat)}
            projects={projects}
            played={played}
            secondTrickTaken={round.currentTrickIndex >= 2 && !trickOnTable}
          />
        );
      })}
    </>
  );
};
