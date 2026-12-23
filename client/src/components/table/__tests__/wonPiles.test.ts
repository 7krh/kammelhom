import { describe, expect, it } from 'vitest';
import type { ClientMatchView } from '@kammelhom/engine';
import { PILE_CARD_W, computeStageMetrics, getStageRegion, pilePoint } from '../../../layout/stageAdapter';
import { tricksWon } from '../WonPiles';

describe('piles of won tricks', () => {
  it('counts a trick for its winner once it has left the table', () => {
    const match = { round: { completedTricks: [2, 2, 1].map((winnerSeat) => ({ winnerSeat })) } } as unknown as ClientMatchView;
    expect(tricksWon(match, false)).toEqual({ 0: 0, 1: 1, 2: 2, 3: 0 });
    expect(tricksWon(match, true)).toEqual({ 0: 0, 1: 0, 2: 2, 3: 0 });
  });

  it.each([[393, 745], [390, 844], [1280, 720], [844, 390]])('lie in front of their player, clear of the dock (%i×%i)', (w, h) => {
    const region = getStageRegion(computeStageMetrics(w, h));
    const middle = region.playgroundCenterX;
    expect(pilePoint(region, 'left').y).toBe(region.playgroundCenterY);
    if (region.mode !== 'landscape') expect(pilePoint(region, 'bottom').x).toBe(middle);
    for (const position of ['bottom', 'top', 'left', 'right'] as const) {
      const { x, y } = pilePoint(region, position);
      expect(x).toBeGreaterThan(PILE_CARD_W);
      expect(x).toBeLessThan(region.canvasW - PILE_CARD_W);
      expect(y).toBeGreaterThan(region.topbarHeight);
      expect(y).toBeLessThan(region.canvasH - region.dockHeight - (region.mode === 'landscape' ? 0 : region.handCardH - region.handOverlap));
    }
  });
});
