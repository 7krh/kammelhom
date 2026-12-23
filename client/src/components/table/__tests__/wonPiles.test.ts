import { describe, expect, it } from 'vitest';
import type { ClientMatchView } from '@kammelhom/engine';
import { computeStageMetrics, frontPoint, getStageRegion, handTop } from '../../../layout/stageAdapter';
import { tricksWon } from '../WonPiles';

describe('piles of won tricks', () => {
  it('counts a trick for its winner once it has left the table', () => {
    const match = { round: { completedTricks: [2, 2, 1].map((winnerSeat) => ({ winnerSeat })) } } as unknown as ClientMatchView;
    expect(tricksWon(match, false)).toEqual({ 0: 0, 1: 1, 2: 2, 3: 0 });
    expect(tricksWon(match, true)).toEqual({ 0: 0, 1: 0, 2: 2, 3: 0 });
  });

  it.each([[393, 745], [390, 844], [1280, 720], [844, 390]])('lie in front of their player and clear of the played cards (%i×%i)', (w, h) => {
    const region = getStageRegion(computeStageMetrics(w, h));
    const { playgroundCenterX: cx, playgroundCenterY: cy, playgroundScale, cardSlots, smallW, smallH } = region;
    const at = (position: 'bottom' | 'top' | 'left' | 'right') => frontPoint(region, position, smallW);
    expect([at('top').x, at('bottom').x, at('left').y, at('right').y]).toEqual([cx, cx, cy, cy]);
    expect(at('bottom').y + smallH / 2).toBeLessThan(handTop(region));
    const under = (at('bottom').y - smallH / 2) - (cy + (cardSlots.bottom.cssY + region.cardH / 2) * playgroundScale);
    // Held sideways there is less height, so the trick may cover the edge of a pile
    expect(under).toBeGreaterThan(region.mode === 'landscape' ? -20 : -12);
    expect(at('right').x - smallW / 2 - (cx + (cardSlots.right.cssX + region.cardW / 2) * playgroundScale)).toBeGreaterThan(-12);
  });
});
