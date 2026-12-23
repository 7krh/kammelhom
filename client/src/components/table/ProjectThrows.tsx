import React, { useEffect, useState } from 'react';
import { ClientMatchView, Project, ProjectType, Seat } from '@kammelhom/engine';
import { StageRegion, frontPoint, smallRowWidth, smallStep } from '../../layout/stageAdapter';
import { dir, t } from '../../i18n';
import { PICK_UP_MS, RugPuff, THROW_HIT, THROW_MS, TablePosition, ThrownCard, seatPoint } from './ThrownCard';

const LABELS: Record<ProjectType, string> = { sira: 'سرا', '50': '50', '100': '100', '400': '400' };

/** A project stays this long, or until a moment after the second trick is taken. */
const SHOW_MS = 4000;
const AFTER_TRICK_MS = 1000;

const CARD_GAP_MS = 60;
const GAP = 10;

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
    .map((project) => ({ project, cards: project.cards.filter((c) => !played.has(c.id)) }))
    .filter((g) => g.cards.length > 0);
  const { smallW, smallH, playgroundScale, cardH } = region;
  const step = smallStep(region);
  // Two projects lie side by side in front of the top and bottom players, one above the other at the sides
  const inRow = position === 'top' || position === 'bottom';
  const widths = groups.map((g) => smallRowWidth(region, g.cards.length));
  const rowWidth = widths.reduce((sum, w) => sum + w, 0) + GAP * (groups.length - 1);
  const spot = frontPoint(region, position, inRow ? rowWidth : Math.max(...widths));
  // On a phone the trick reaches the players at the sides, so theirs lie just above it
  const blockH = groups.length * (smallH + GAP);
  if (!inRow && region.mode === 'phone') spot.y -= (cardH * playgroundScale + blockH) / 2;
  let rowX = spot.x - rowWidth / 2;
  let order = 0;

  return (
    <div dir="ltr" data-testid={`revealed-projects-${position}`} className="pointer-events-none absolute left-0 top-0 z-[15]">
      {groups.map(({ project, cards }, g) => {
        const width = widths[g];
        const x = inRow ? rowX + width / 2 : spot.x;
        const y = inRow ? spot.y : spot.y + (g - (groups.length - 1) / 2) * (smallH + GAP);
        rowX += width + GAP;
        const first = order;
        const landed = (order + cards.length - 1) * CARD_GAP_MS + THROW_MS * THROW_HIT;
        return (
          <React.Fragment key={project.id}>
            <RugPuff x={x} y={y} width={width + 90} delayMs={landed} />
            {cards.map((card, i) => {
              const o = i - (cards.length - 1) / 2;
              order++;
              return (
                <ThrownCard
                  key={card.id}
                  card={card}
                  x={x + o * step}
                  y={y}
                  width={smallW}
                  from={from}
                  delayMs={(first + i) * CARD_GAP_MS}
                  zIndex={10 * g + i}
                  turnsUp={position !== 'bottom'}
                  pickUpTo={stage === 'leaving' ? from : null}
                />
              );
            })}
            <span
              className="absolute left-0 top-0 transition-transform duration-300"
              style={{ transform: `translate(${x}px, ${y + smallH / 2 - 27}px)`, zIndex: 50 }}
            >
              <span
                dir={dir()}
                className="project-tag absolute whitespace-nowrap rounded-full px-3 text-[22px] font-bold leading-[28px]"
                style={{ animationDelay: `${landed}ms`, opacity: stage === 'leaving' ? 0 : 1 }}
              >
                {t(LABELS[project.type])}
              </span>
            </span>
          </React.Fragment>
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
