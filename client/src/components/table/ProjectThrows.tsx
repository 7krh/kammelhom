import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, ClientMatchView, PROJECT_LABELS_AR, Project, ProjectType, Seat } from '@kammelhom/engine';
import { SETTLE_MS, Vec, isStill, rememberTableCard } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { PROJECT_HIT_MS } from '../../audio/sounds';
import { dir, t } from '../../i18n';
import { StageRegion, projectRow } from '../../layout/stageAdapter';
import { PlayingCard, lampOn } from '../cards/PlayingCard';
import { TablePosition, scatter, seatPoint } from './throws';

/** A project stays this long, or until a moment after the second trick is taken. */
const SHOW_MS = 4600;
const AFTER_TRICK_MS = 1000;
const PICK_UP_MS = 300;

/** The played card lands first. Then the whole project hits the rug as one packet, and a hand sweeps it open. */
const FLY_MS = 320;
const SWEEP_AT = PROJECT_HIT_MS + 70;
const SWEEP_MS = 260;
const SWEPT = SWEEP_AT + SWEEP_MS;
const STEPS = 10;
/** About as wide as a letter of the name is. */
const NAME_LETTER_W = 22;

/** The better the project, the higher it is thrown. */
const HEIGHT: Record<ProjectType, number> = { sira: 0.2, '50': 0.24, '100': 0.29, '400': 0.34 };

type Place = Vec & { rot: number };

/** Where a card is compared to where it will lie. */
const pose = (at: Vec, to: Vec, turn: number, size = 1): string =>
  `translate(${at.x - to.x}px, ${at.y - to.y}px) scale(${size}) rotate(${turn}deg)`;

/** The packet on its way from the player to the rug: fast off the hand, still moving when it hits. */
function packetFrames(from: Vec, to: Place, height: number, fromScale: number, calm: boolean) {
  const spin = calm ? 0 : from.x > to.x ? 34 : -34;
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const u = i / STEPS;
    const left = 1 - (1.4 * u - 0.4 * u * u);
    const up = calm ? 0 : 4 * u * (1 - u);
    return {
      x: to.x + (from.x - to.x) * left,
      y: to.y + (from.y - to.y) * left,
      size: (1 + (fromScale - 1) * left) * (1 + height * up) * (calm ? 1 : 1 - 0.03 * u ** 6),
      turn: spin * left,
      up,
      ms: u * FLY_MS,
    };
  });
}

interface RowCardProps {
  card: Card;
  index: number;
  row: ReturnType<typeof projectRow>;
  packet: ReturnType<typeof packetFrames>;
  last: number;
  turnsUp: boolean;
  pickUpTo: Vec | null;
}

const RowCard: React.FC<RowCardProps> = ({ card, index, row, packet, last, turnsUp, pickUpTo }) => {
  const placeRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const lie = row.at(index);
  const pickedUp = Boolean(pickUpTo);
  const pickedUpRef = useRef(false);
  pickedUpRef.current = pickedUp;

  useLayoutEffect(() => {
    const place = placeRef.current;
    const ms = SWEPT + SETTLE_MS;
    const start = PROJECT_HIT_MS - FLY_MS;
    const first = row.at(0);
    const loose = isCalm() ? 0 : scatter(card.id).rot * 1.5;
    const settle = 'cubic-bezier(0.2, 0.7, 0.3, 1)';
    const frames: Keyframe[] = [
      { opacity: 0, transform: 'none', offset: 0, easing: 'step-end' },
      ...packet.map((p, i) => ({
        opacity: 1,
        transform: pose(p, lie, first.rot - lie.rot + p.turn + loose, p.size),
        offset: (start + p.ms) / ms,
        easing: i === packet.length - 1 ? settle : 'linear',
      })),
    ];
    // All cards go with the hand; each stays where its own place is
    for (let i = 0; i <= STEPS; i++) {
      const u = i / STEPS;
      const hand = (1 - (1 - u) ** 2.2) * last;
      const at = row.at(Math.min(index, hand));
      frames.push({ opacity: 1, transform: pose(at, lie, at.rot - lie.rot + (hand < index ? loose : 0)), offset: (SWEEP_AT + u * SWEEP_MS) / ms, easing: 'linear' });
    }
    frames.push({ opacity: 1, transform: 'none' });
    const flight = isStill() ? undefined : cardRef.current?.animate(frames, { duration: ms, fill: 'backwards' });
    return () => {
      flight?.cancel();
      // Played from the rug: its trick copy starts here instead of at the seat
      if (place && turnsUp && !pickedUpRef.current) rememberTableCard(card.id, place);
    };
    // Thrown once; closing up after a card is played is a transition.
  }, []);

  useLayoutEffect(() => {
    if (!pickUpTo) return;
    const first = row.at(0);
    const up = cardRef.current?.animate(
      [
        { opacity: 1, transform: 'none', easing: 'cubic-bezier(0.45, 0, 0.25, 1)' },
        { opacity: 1, transform: pose(first, lie, first.rot - lie.rot), offset: 0.45, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)' },
        { opacity: 1, offset: 0.85 },
        { opacity: 0, transform: pose(pickUpTo, lie, first.rot - lie.rot, 0.5) },
      ],
      { duration: PICK_UP_MS, fill: 'forwards' }
    );
    return () => up?.cancel();
  }, [pickedUp]);

  const { width, height } = row;
  return (
    <div
      ref={placeRef}
      data-thrown-card={card.id}
      className="absolute left-0 top-0 transition-transform duration-300 ease-[var(--ease-out)]"
      style={{ transform: `translate(${lie.x}px, ${lie.y}px)`, zIndex: index }}
    >
      <div ref={cardRef} className="absolute left-0 top-0">
        <div
          className="card-dealt absolute"
          style={{ left: -width / 2, top: -height / 2, width, height, rotate: `${lie.rot}deg`, '--deal-delay': `${PROJECT_HIT_MS - FLY_MS}ms` } as React.CSSProperties}
        >
          <PlayingCard card={card} small flipOnEnter={turnsUp} faceDown={pickedUp && turnsUp} style={{ width, height, borderRadius: 8, ...lampOn(lie.rot) }} />
        </div>
      </div>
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
  const shadowRef = useRef<HTMLDivElement | null>(null);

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

  // Only what is still in the hand: 9-8-7 with the 9 and 8 gone is a lone 7
  const groups = projects
    .map((project) => project.cards.filter((c) => !played.has(c.id)))
    .filter((cards) => cards.length > 0);
  // One row for everything, with an empty place between two projects
  const held = groups.flatMap((cards, g) => (g === 0 ? cards : [null, ...cards]));
  const row = projectRow(region, position, held.length);
  const from = seatPoint(region, position);
  const best = Math.max(...projects.map((p) => HEIGHT[p.type]));
  const packet = packetFrames(from, row.at(0), best, position === 'bottom' ? region.handCardW / row.width : 0.5, isCalm());

  useLayoutEffect(() => {
    if (isCalm() || isStill()) return;
    const to = row.at(0);
    const shade = shadowRef.current?.animate(
      packet.map((p) => ({
        opacity: Math.min(1, p.ms / 60) * (0.65 - 0.25 * p.up),
        transform: pose({ x: p.x + 3 + 24 * p.up, y: p.y + 4 + 38 * p.up }, to, p.turn, p.size),
      })),
      { duration: FLY_MS, delay: PROJECT_HIT_MS - FLY_MS }
    );
    return () => shade?.cancel();
  }, []);

  if (stage === 'gone' || held.length === 0) return null;

  const { x, y, rot } = row.at(0);
  const words = projects.map((p) => t(PROJECT_LABELS_AR[p.type])).join(' + ');
  const name = row.name(words.length * NAME_LETTER_W + 32);
  return (
    <>
      <div dir="ltr" data-testid={`revealed-projects-${position}`} className="pointer-events-none absolute left-0 top-0 z-[22]">
        <div className="absolute left-0 top-0" style={{ transform: `translate(${x}px, ${y}px)` }}>
          <div ref={shadowRef} className="absolute left-0 top-0 opacity-0">
            <div className="thrown-shadow absolute" style={{ left: -row.width / 2, top: -row.height / 2, width: row.width, height: row.height, rotate: `${rot}deg` }} />
          </div>
        </div>
        {held.map(
          (card, i) =>
            card && (
              <RowCard
                key={card.id}
                card={card}
                index={i}
                row={row}
                packet={packet}
                last={held.length - 1}
                turnsUp={position !== 'bottom'}
                pickUpTo={stage === 'leaving' ? from : null}
              />
            )
        )}
      </div>
      {/* Over the backs of the owner's cards */}
      <div className="pointer-events-none absolute z-[31]" style={{ left: name.x, top: name.y, scale: region.seatScale, transformOrigin: '0 0' }}>
        <div
          dir={dir()}
          className="project-name"
          data-leaves={stage === 'leaving' || undefined}
          style={{ translate: `${-100 * name.from}% -50%`, '--project-named': `${SWEPT - 60}ms` } as React.CSSProperties}
        >
          {words}
        </div>
      </div>
    </>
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
