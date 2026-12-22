import React from 'react';
import {
  GameMode,
  Project,
  ProjectType,
  Seat,
} from '@kammelhom/engine';
import { StageRegion } from '../../layout/stageAdapter';
import {
  MAX_PROJECTS_IN_HAND,
  ProjectSelectionCounts,
  getOrderedProjectTypes,
  getTotalSelectedProjects,
} from '../../gameplay/projectSelection';
import { PlayingCard } from '../cards/PlayingCard';
import { dir, t } from '../../i18n';

const TRAY_LABELS: Record<ProjectType, string> = {
  sira: 'سرا',
  '50': '50',
  '100': '100',
  '400': '400',
};

interface ProjectDeclarationPanelProps {
  mode: GameMode;
  selectedCounts: ProjectSelectionCounts;
  onSelectType: (type: ProjectType) => void;
}

/**
 * Pure NO-HINT `المشاريع` tray docked directly above the bottom Userbox:
 * - Sun (`صن`):  400 [0] | 100 [0] | 50 [0] | سرا [0]  (ALL 4 clickable — zero hints!)
 * - Hokm (`حكم`): 100 [0] | 50 [0] | سرا [0]            (400 NEVER in Hokm!)
 * - Player chooses their own counts freely up to the mathematical 8-card hand cap (2 total).
 * - Validated on the server against the player's actual hand on Trick 1 play, then compared & placed on Trick 2.
 */
export const ProjectDeclarationPanel: React.FC<ProjectDeclarationPanelProps> = ({
  mode,
  selectedCounts,
  onSelectType,
}) => {
  const orderedTypes = getOrderedProjectTypes(mode);
  const totalSelected = getTotalSelectedProjects(selectedCounts);

  return (
    <div
      dir="ltr"
      data-testid="projects-panel"
      className="animate-sawa-slide tray w-full px-4 pt-3 pb-4 flex items-center justify-center gap-3 select-none"
    >
      {orderedTypes.map((type) => {
        const selectedCount = selectedCounts[type];
        const isSelected = selectedCount > 0;
        const atGlobalCapElsewhere =
          totalSelected >= MAX_PROJECTS_IN_HAND && selectedCount === 0;

        return (
          <button
            key={type}
            type="button"
            disabled={atGlobalCapElsewhere}
            data-testid={`project-btn-${type}`}
            data-selected-count={selectedCount}
            onClick={() => onSelectType(type)}
            className={[
              'flex-1 h-[84px] land:h-[100px] rounded-2xl px-4 flex items-center justify-between gap-2',
              atGlobalCapElsewhere
                ? 'btn-night'
                : isSelected
                  ? 'btn-gold cursor-pointer'
                  : 'btn-sand cursor-pointer',
            ].join(' ')}
          >
            <span
              data-testid={`project-counter-${type}`}
              className={[
                'min-w-[48px] h-[52px] px-2 rounded-xl flex items-center justify-center text-[30px] font-bold',
                isSelected
                  ? 'bg-[var(--night-700)] text-[#ffd56b]'
                  : 'bg-white text-[var(--night-700)]',
              ].join(' ')}
            >
              {selectedCount}
            </span>

            <span className="flex-1 text-center text-[32px] font-bold leading-none">
              {t(TRAY_LABELS[type])}
            </span>
          </button>
        );
      })}
    </div>
  );
};

type TablePosition = 'bottom' | 'right' | 'top' | 'left';

const FAN_CARD_W = 124;
const FAN_CARD_H = 184;

interface FanSlot {
  x: number;
  y: number;
  /** Direction the cards point, in degrees. */
  rot: number;
  /** Where the cards slide out from, relative to the fan. */
  from: { x: number; y: number };
  /** The label's place when the end of the fan is covered (phone sides). */
  label?: { x: number; y: number };
}

/** A seat's fans sit beside it, clear of the trick. Only one team ever reveals projects. */
function fanSlots(region: StageRegion, position: TablePosition, count: number): FanSlot[] {
  const { playgroundCenterX: cx, playgroundCenterY: cy } = region;
  const phone = region.canvasW < 1200;
  const landscape = region.mode === 'landscape';
  if (position === 'left' || position === 'right') {
    const side = position === 'left' ? 1 : -1;
    const seatX = position === 'left' ? region.leftSeatLeft : region.rightSeatLeft;
    const x = seatX + side * (phone ? 138 : landscape ? 184 : 196);
    const ys = phone ? [226, -226] : landscape ? [count > 1 ? 0 : -90, -230] : count > 1 ? [60, -190] : [20];
    return ys.map((dy) => ({
      x,
      y: cy + dy,
      rot: side * 90,
      from: { x: -side * 150, y: 0 },
      label: phone ? { x: -side * 142, y: dy > 0 ? 30 : -42 } : undefined,
    }));
  }
  if (position === 'top') {
    const y = Math.max(region.topSeatTop + 150 * region.seatScale, region.topbarHeight + 100);
    return [-1, 1].map((side) => ({
      x: cx + side * 240,
      y,
      rot: 0,
      from: { x: -side * 170, y: 0 },
    }));
  }
  const y = cy + (phone ? 226 : landscape ? 0 : 95);
  return [1, -1].map((side) => ({
    x: cx + side * (phone ? 320 : landscape ? 440 : 340),
    y,
    rot: 0,
    from: { x: -side * 60, y: 260 },
  }));
}

interface ProjectRevealLayerProps {
  region: StageRegion;
  projectsBySeat?: Partial<Record<Seat, Project[]>>;
  getRelativePosition: (seat: Seat) => TablePosition;
}

/** Winning projects on the table (Trick 2+): one labelled fan per project, opening from its seat. */
export const ProjectRevealLayer: React.FC<ProjectRevealLayerProps> = ({
  region,
  projectsBySeat,
  getRelativePosition,
}) => (
  <>
    {([0, 1, 2, 3] as Seat[]).map((seat) => {
      const projects = projectsBySeat?.[seat];
      if (!projects?.length) return null;
      const position = getRelativePosition(seat);
      const slots = fanSlots(region, position, projects.length);
      return (
        <div
          key={seat}
          dir="ltr"
          data-testid={`revealed-projects-${position}`}
          className="pointer-events-none absolute left-0 top-0 z-[15]"
        >
          {projects.map((project, p) => {
            const slot = slots[p % slots.length];
            const n = project.cards.length;
            const spread = n > 4 ? 40 : n > 3 ? 46 : 56;
            const sideways = slot.rot !== 0;
            return (
              <div
                key={project.id}
                data-testid="cards-revealer"
                className="absolute"
                style={{ left: slot.x, top: slot.y }}
              >
                {project.cards.map((card, i) => {
                  const o = i - (n - 1) / 2;
                  const step = o * spread;
                  return (
                    <div
                      key={card.id}
                      className="project-fan-card absolute"
                      style={
                        {
                          left: -FAN_CARD_W / 2,
                          top: -FAN_CARD_H / 2,
                          animationDelay: `${i * 70}ms`,
                          transform: sideways
                            ? `translate(0px, ${step * Math.sign(slot.rot)}px) rotate(${slot.rot + o * 8}deg)`
                            : `translate(${step}px, ${o * o * 4}px) rotate(${o * 8}deg)`,
                          '--fan-from': `translate(${slot.from.x}px, ${slot.from.y}px) rotate(${slot.rot}deg) scale(0.7)`,
                        } as React.CSSProperties
                      }
                    >
                      <PlayingCard
                        card={card}
                        className="shadow-[0_3px_8px_rgba(0,0,0,0.4)]"
                        style={{ width: FAN_CARD_W, height: FAN_CARD_H }}
                      />
                    </div>
                  );
                })}
                <span
                  dir={dir()}
                  className="animate-pop-in absolute z-10 whitespace-nowrap rounded-full say px-5 text-[30px] font-bold leading-[42px]"
                  style={{
                    translate: '-50% 0',
                    left: slot.label?.x,
                    top: slot.label?.y ?? (sideways ? Math.sign(slot.rot) * (((n - 1) / 2) * spread + 64) - 20 : 66),
                  }}
                >
                  {t(TRAY_LABELS[project.type])}
                </span>
              </div>
            );
          })}
        </div>
      );
    })}
  </>
);
