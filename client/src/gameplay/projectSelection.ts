import { GameMode, ProjectCounts, ProjectType } from '@kammelhom/engine';

export type ProjectSelectionCounts = ProjectCounts;

export const MAX_PROJECTS_IN_HAND = 2;

export function createEmptyProjectCounts(): ProjectSelectionCounts {
  return {
    '400': 0,
    '100': 0,
    '50': 0,
    sira: 0,
  };
}

/**
 * Official Saudi Baloot project tray order (L -> R):
 * - Sun:  400, 100, 50, Sira  (all 4 always clickable — ZERO hints!)
 * - Hokm: 100, 50, Sira       (400 is NEVER in Hokm; 4 Aces = 100 in Hokm!)
 */
export function getOrderedProjectTypes(mode: GameMode): ProjectType[] {
  return mode === 'sun' ? ['400', '100', '50', 'sira'] : ['100', '50', 'sira'];
}

export function getTotalSelectedProjects(counts: ProjectSelectionCounts): number {
  return counts['400'] + counts['100'] + counts['50'] + counts.sira;
}

/**
 * Pure blind counter cycling (ZERO peeking at the player's hand — no hints!):
 * - `'400'` is disallowed in Hokm and capped at 1 in Sun.
 * - `'100'`, `'50'`, `'sira'` are each capped at 2.
 * - Total selected projects across all types is capped at 2 (mathematically max 2 non-overlapping sets in an 8-card hand).
 * - Clicking past the cap cleanly cycles back to 0 so players can adjust or clear any selection.
 */
export function incrementProjectSelection(
  current: ProjectSelectionCounts,
  type: ProjectType,
  mode: GameMode
): ProjectSelectionCounts {
  if (type === '400' && mode !== 'sun') {
    return current;
  }
  const typeCap = type === '400' ? 1 : 2;
  const totalWithoutType = getTotalSelectedProjects(current) - current[type];
  const allowedMax = Math.min(typeCap, Math.max(0, MAX_PROJECTS_IN_HAND - totalWithoutType));

  if (allowedMax <= 0) {
    // At global cap on other types: if this type is already 0, leave unchanged; if >0, reset to 0
    return current[type] > 0 ? { ...current, [type]: 0 } : current;
  }

  const nextVal = current[type] >= allowedMax ? 0 : current[type] + 1;
  return {
    ...current,
    [type]: nextVal,
  };
}
