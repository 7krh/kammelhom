import React, { useEffect, useState } from 'react';
import { ClientMatchView, Project, ProjectType, Seat } from '@kammelhom/engine';
import { Vec } from '../../animations/cardMotion';
import { SEAT_HEIGHT, StageRegion } from '../../layout/stageAdapter';
import { dir, t } from '../../i18n';
import { PICK_UP_MS, RugPuff, THROW_HIT, THROW_MS, TablePosition, ThrownCard, handTop, scatter, seatPoint } from './ThrownCard';

const LABELS: Record<ProjectType, string> = { sira: 'سرا', '50': '50', '100': '100', '400': '400' };

/** A project stays this long, or until a moment after the second trick is taken. */
const SHOW_MS = 4000;
const AFTER_TRICK_MS = 1000;

const CARD_W = 112;
const CARD_H = 166;
const STEP = 38;
const CARD_GAP_MS = 60;

interface Spot extends Vec {
  /** Two projects lie side by side, or one below the other where the rug is narrow. */
  stack: 'row' | 'column';
}

/** The free place in front of a player, beside the trick. */
function spotFor(region: StageRegion, position: TablePosition): Spot {
  const { playgroundCenterX: cx, playgroundCenterY: cy, canvasW, mode } = region;
  const phone = mode === 'phone';
  const landscape = mode === 'landscape';
  if (position === 'bottom') {
    if (landscape) return { x: cx + 430, y: cy - 24, stack: 'column' };
    return { x: phone ? canvasW - 218 : cx + 300, y: handTop(region) - CARD_H / 2 - (phone ? 34 : 10), stack: 'row' };
  }
  if (position === 'top') {
    const seatBottom = region.topSeatTop + SEAT_HEIGHT * region.seatScale;
    return { x: phone ? 218 : cx - 310, y: seatBottom - CARD_H / 2 - (phone ? 30 : 6), stack: 'row' };
  }
  const side = position === 'left' ? -1 : 1;
  // Phones have no room beside the trick, so it goes above the player's cards
  if (phone) return { x: cx + side * 292, y: region.sideSeatY - 258, stack: 'row' };
  return { x: cx + side * (landscape ? 430 : 334), y: cy - (landscape ? 70 : 0), stack: 'column' };
}

const widthOf = (cards: number) => CARD_W + (cards - 1) * STEP;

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

  const spot = spotFor(region, position);
  const from = seatPoint(region, position);
  // Only what is still in the hand: 9-8-7 with the 9 and 8 gone is a lone 7
  const groups = projects
    .map((project) => ({ project, cards: project.cards.filter((c) => !played.has(c.id)) }))
    .filter((g) => g.cards.length > 0);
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
        const landed = (order + cards.length - 1) * CARD_GAP_MS + THROW_MS * THROW_HIT;
        return (
          <React.Fragment key={project.id}>
            <RugPuff x={x} y={y} width={width + 150} delayMs={landed} />
            {cards.map((card, i) => {
              const o = i - (cards.length - 1) / 2;
              const off = scatter(card.id);
              order++;
              return (
                <ThrownCard
                  key={card.id}
                  card={card}
                  x={x + o * STEP}
                  y={y + o * o * 2 + off.y}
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
              style={{ transform: `translate(${x}px, ${y + CARD_H / 2 - 26}px)`, zIndex: 50 }}
            >
              <span
                dir={dir()}
                className="project-tag absolute whitespace-nowrap rounded-full px-5 text-[30px] font-bold leading-[42px]"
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
