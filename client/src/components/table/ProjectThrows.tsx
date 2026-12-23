import React, { useEffect, useState } from 'react';
import { ClientMatchView, Project, ProjectType, Seat } from '@kammelhom/engine';
import { Vec } from '../../animations/cardMotion';
import { StageRegion, frontPoint } from '../../layout/stageAdapter';
import { dir, t } from '../../i18n';
import { PICK_UP_MS, RugPuff, THROW_HIT, THROW_MS, TablePosition, ThrownCard, scatter, seatPoint } from './ThrownCard';

const LABELS: Record<ProjectType, string> = { sira: 'سرا', '50': '50', '100': '100', '400': '400' };

/** A project stays this long, or until a moment after the second trick is taken. */
const SHOW_MS = 4000;
const AFTER_TRICK_MS = 1000;

const CARD_W = 70;
const CARD_H = 104;
const STEP = 25;
const CARD_GAP_MS = 60;

interface Spot extends Vec {
  /** Two projects lie side by side in front of the top and bottom players, one above the other at the sides. */
  stack: 'row' | 'column';
}

/** In front of the player, at their edge of the rug. */
function spotFor(region: StageRegion, position: TablePosition, count: number): Spot {
  const p = frontPoint(region, position, WIDEST, CARD_H);
  if (position === 'top' || position === 'bottom') {
    // Held sideways the trick fills the height of the rug, so these two lie beside it
    if (region.mode === 'landscape') p.x += position === 'top' ? -250 : 410;
    return { ...p, stack: 'row' };
  }
  // On a phone the trick reaches the players at the sides, so theirs lie just above it
  if (region.mode === 'phone') p.y -= 100 + (count * (CARD_H + 8)) / 2;
  if (region.mode === 'landscape') p.x += position === 'left' ? -95 : 95;
  return { ...p, stack: 'column' };
}

const widthOf = (cards: number) => CARD_W + (cards - 1) * STEP;
const WIDEST = widthOf(5);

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
  const spot = spotFor(region, position, groups.length);
  const gap = 14;
  const rowWidth = groups.reduce((sum, g) => sum + widthOf(g.cards.length), 0) + gap * (groups.length - 1);
  let rowX = spot.x - rowWidth / 2;
  let order = 0;

  return (
    <div dir="ltr" data-testid={`revealed-projects-${position}`} className="pointer-events-none absolute left-0 top-0 z-[15]">
      {groups.map(({ project, cards }, g) => {
        const width = widthOf(cards.length);
        const x = spot.stack === 'row' ? rowX + width / 2 : spot.x;
        const y = spot.stack === 'row' ? spot.y : spot.y + (g - (groups.length - 1) / 2) * (CARD_H + 8);
        rowX += width + gap;
        const first = order;
        // A played card can cover the middle of the front row, so the names stand at its ends
        const tagX = spot.stack === 'column' ? x : x + (g === 0 && groups.length > 1 ? -1 : 1) * (width / 2 + 14);
        const landed = (order + cards.length - 1) * CARD_GAP_MS + THROW_MS * THROW_HIT;
        return (
          <React.Fragment key={project.id}>
            <RugPuff x={x} y={y} width={width + 90} delayMs={landed} />
            {cards.map((card, i) => {
              const o = i - (cards.length - 1) / 2;
              const off = scatter(card.id);
              order++;
              return (
                <ThrownCard
                  key={card.id}
                  card={card}
                  x={x + o * STEP}
                  y={y + o * o + off.y / 2}
                  rot={o * 5 + off.rot}
                  width={CARD_W}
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
              style={{ transform: `translate(${tagX}px, ${y + CARD_H / 2 - 30}px)`, zIndex: 50 }}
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
