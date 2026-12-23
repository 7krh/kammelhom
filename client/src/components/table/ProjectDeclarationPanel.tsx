import React from 'react';
import {
  GameMode,
  ProjectType,
} from '@kammelhom/engine';
import {
  MAX_PROJECTS_IN_HAND,
  ProjectSelectionCounts,
  getOrderedProjectTypes,
  getTotalSelectedProjects,
} from '../../gameplay/projectSelection';
import { t } from '../../i18n';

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
 * Pure no-hint `المشاريع` tray docked directly above the bottom Userbox:
 * - Sun (`صن`):  400 [0] | 100 [0] | 50 [0] | سرا [0]  (all 4 clickable — no hints)
 * - Hokm (`حكم`): 100 [0] | 50 [0] | سرا [0]            (400 never in Hokm)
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
