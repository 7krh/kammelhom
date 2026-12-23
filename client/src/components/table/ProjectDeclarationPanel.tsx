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
 * Pure no-hint `المشاريع` buttons on the shelf behind the dock:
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
      className="w-full flex items-stretch gap-3 select-none"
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
              'shelf-button flex items-center gap-2 px-4',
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
                'w-[52px] h-[60px] rounded-xl border-3 border-[var(--line)] flex items-center justify-center font-bold text-[34px]',
                isSelected
                  ? 'bg-[var(--night-700)] text-[#ffd56b]'
                  : 'bg-[#fffaf0] text-[var(--night-700)]',
              ].join(' ')}
            >
              {selectedCount}
            </span>

            <span className="flex-1 text-center leading-none">
              {t(TRAY_LABELS[type])}
            </span>
          </button>
        );
      })}
    </div>
  );
};
