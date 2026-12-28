import React, { useEffect, useState } from 'react';
import { ClientMatchView, Project, Seat } from '@kammelhom/engine';
import { StageRegion, fanPoint } from '../../layout/stageAdapter';
import { PICK_UP_MS, TablePosition, ThrownCard, seatPoint } from './ThrownCard';

/** A project stays this long, or until a moment after the second trick is taken. */
const SHOW_MS = 4000;
const AFTER_TRICK_MS = 1000;

const CARD_GAP_MS = 60;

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

  if (stage === 'gone') return null;

  const from = seatPoint(region, position);
  // Only what is still in the hand: 9-8-7 with the 9 and 8 gone is a lone 7
  const groups = projects
    .map((project) => project.cards.filter((c) => !played.has(c.id)))
    .filter((cards) => cards.length > 0);
  // One fan for everything, with an empty place between two projects
  const held = groups.flatMap((cards, g) => (g === 0 ? cards : [null, ...cards]));

  return (
    <div dir="ltr" data-testid={`revealed-projects-${position}`} className="pointer-events-none absolute left-0 top-0 z-[22]">
      {held.map((card, i) => {
        if (!card) return null;
        const { x, y, rot } = fanPoint(region, position, i, held.length);
        return (
          <ThrownCard
            key={card.id}
            card={card}
            x={x}
            y={y}
            rot={rot}
            width={region.fanW}
            from={from}
            delayMs={i * CARD_GAP_MS}
            zIndex={i}
            turnsUp={position !== 'bottom'}
            pickUpTo={stage === 'leaving' ? from : null}
          />
        );
      })}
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
