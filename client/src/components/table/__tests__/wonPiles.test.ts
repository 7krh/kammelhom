import { describe, expect, it } from 'vitest';
import type { ClientMatchView } from '@kammelhom/engine';
import { SEAT_WIDTH, computeStageMetrics, getStageRegion, pilePoint } from '../../../layout/stageAdapter';
import { lieOf, tricksWon } from '../WonPiles';

describe('piles of won tricks', () => {
  it('gives a trick to the partner of its winner once it has left the table', () => {
    const match = { round: { completedTricks: [2, 2, 1].map((winnerSeat) => ({ winnerSeat })) } } as unknown as ClientMatchView;
    expect(tricksWon(match, false)).toEqual({ 0: 2, 1: 0, 2: 0, 3: 1 });
    expect(tricksWon(match, true)).toEqual({ 0: 2, 1: 0, 2: 0, 3: 0 });
  });

  it.each([[393, 745], [390, 844], [900, 560], [1280, 720], [844, 390]])('lie on the corners of the rug, clear of the plates (%i×%i)', (w, h) => {
    const region = getStageRegion(computeStageMetrics(w, h));
    const { playgroundCenterX: cx, playgroundCenterY: cy, rugWidth, rugHeight, pileH } = region;
    const [top, bottom, left, right] = (['top', 'bottom', 'left', 'right'] as const).map((p) => pilePoint(region, p));
    expect([bottom.x - cx, right.x - cx]).toEqual([cx - top.x, cx - left.x]);
    expect(right.x + pileH / 2).toBeLessThan(Math.min(cx + rugWidth / 2, region.rightSeatLeft - (SEAT_WIDTH / 2) * region.seatScale));
    expect(bottom.y + pileH / 2).toBeLessThan(cy + rugHeight / 2);
    expect(left.y).toBe(bottom.y);
    expect(top.y).toBe(right.y);
    expect(top.y + pileH).toBeLessThan(left.y);
  });

  it('grow with every trick and lie crossed', () => {
    const lies = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => lieOf(n, 92));
    lies.slice(1).forEach((lie, i) => expect(Math.abs(lie.rot - lies[i].rot)).toBeGreaterThan(80));
    expect(lies[7].y).toBeLessThan(lies[0].y - 30);
  });
});
