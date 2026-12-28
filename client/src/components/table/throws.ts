import { Vec } from '../../animations/cardMotion';
import { StageRegion } from '../../layout/stageAdapter';

export type TablePosition = 'bottom' | 'right' | 'top' | 'left';

/** Where a player throws from, in stage px. */
export function seatPoint(region: StageRegion, position: TablePosition): Vec {
  if (position === 'bottom') return { x: region.playgroundCenterX, y: region.canvasH - region.dockHeight - 60 };
  if (position === 'top') return { x: region.playgroundCenterX, y: region.topSeatTop + 150 * region.seatScale };
  return { x: position === 'left' ? region.leftSeatLeft : region.rightSeatLeft, y: region.sideSeatY };
}

/** A small, steady untidiness per card, so thrown cards never line up like a printed fan. */
export function scatter(cardId: string): { x: number; y: number; rot: number } {
  let h = 7;
  for (const ch of cardId) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  const part = (n: number) => ((h * n) % 101) / 50 - 1;
  return { x: part(3) * 4, y: part(17) * 6, rot: part(41) * 3.5 };
}
