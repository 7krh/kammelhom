import { describe, expect, it } from 'vitest';
import type { ClientMatchView } from '@kammelhom/engine';
import { computeStageMetrics, getStageRegion, handTop, pilePoint } from '../../../layout/stageAdapter';
import { tricksWon } from '../WonPiles';

describe('piles of won tricks', () => {
  it('gives a trick to the partner of its winner once it has left the table', () => {
    const match = { round: { completedTricks: [2, 2, 1].map((winnerSeat) => ({ winnerSeat })) } } as unknown as ClientMatchView;
    expect(tricksWon(match, false)).toEqual({ 0: 2, 1: 0, 2: 0, 3: 1 });
    expect(tricksWon(match, true)).toEqual({ 0: 2, 1: 0, 2: 0, 3: 0 });
  });

  it.each([[393, 745], [390, 844], [1280, 720], [844, 390]])('lie beside their player and off the hand (%i×%i)', (w, h) => {
    const region = getStageRegion(computeStageMetrics(w, h));
    const { playgroundCenterX: cx, playgroundCenterY: cy, rugHeight, pileW, pileH } = region;
    const [top, bottom, left, right] = (['top', 'bottom', 'left', 'right'] as const).map((p) => pilePoint(region, p));
    expect([top.x, bottom.x, left.x + right.x]).toEqual([cx, cx, 2 * cx]);
    expect(left.y).toBe(right.y);
    expect(right.x + pileW / 2).toBeLessThan(cx + region.rugWidth / 2);
    expect(bottom.y).toBeGreaterThan(cy + rugHeight / 2);
    expect(bottom.y + pileH / 2).toBeLessThan(handTop(region) + 12);
  });
});
