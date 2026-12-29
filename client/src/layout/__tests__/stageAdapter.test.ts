import { describe, expect, it } from 'vitest';
import {
  LANDSCAPE_DOCK_SIDE,
  SEAT_HEIGHT,
  SEAT_WIDTH,
  computeStageMetrics,
  getStageRegion,
  selectLayoutMode,
} from '../stageAdapter';

const SIDEWAYS: [number, number][] = [
  [667, 375],
  [740, 360],
  [844, 390],
  [932, 430],
];
/** What Discord leaves of a computer's screen, and the browser of a small laptop. */
const STRIPS: [number, number][] = [
  [1596, 728],
  [1366, 650],
];

describe('selectLayoutMode', () => {
  it.each([
    [390, 844, 'phone'],
    [360, 640, 'phone'],
    [768, 1024, 'phone'],
    [1024, 768, 'tablet'],
    [1280, 800, 'tablet'],
    [1920, 1080, 'tablet'],
    [600, 480, 'tablet'],
    [1280, 720, 'tablet'],
    ...SIDEWAYS.map(([w, h]) => [w, h, 'landscape'] as const),
    ...STRIPS.map(([w, h]) => [w, h, 'tablet'] as const),
  ] as const)('%ix%i is %s', (w, h, mode) => {
    expect(selectLayoutMode(w, h)).toBe(mode);
  });
});

describe('the portrait and desktop stages', () => {
  it('keep their approved geometry', () => {
    expect(computeStageMetrics(1920, 1080)).toMatchObject({ designWidth: 1420, designHeight: 1180 });
    // Discord has a shorter window: the same table, only smaller
    expect(computeStageMetrics(1594, 728)).toMatchObject({ designWidth: 1420, designHeight: 1180 });
    expect(computeStageMetrics(390, 844)).toMatchObject({ designWidth: 1020, designHeight: 2207 });
    expect(getStageRegion(computeStageMetrics(1920, 1080))).toMatchObject({
      topSeatTop: 72,
      playgroundCenterY: 533,
      sideSeatY: 533 - 47 * 0.74,
      handWidth: 1080,
    });
  });

  it.each([...STRIPS, [1024, 768], [1280, 800], [1920, 1080], [390, 844], [360, 640], [768, 1024]])('%ix%i keeps the rug between the partner and the hand, with the side players on its edges', (w, h) => {
    const region = getStageRegion(computeStageMetrics(w, h));
    const halfSeat = (SEAT_WIDTH * region.seatScale) / 2;
    expect(region.leftSeatLeft - halfSeat).toBeGreaterThan(0);
    const handTop = region.canvasH - region.dockHeight - region.handCardH + region.handOverlap;
    const { playgroundCenterX: cx, playgroundCenterY: cy, rugWidth, rugHeight } = region;
    expect(cy - rugHeight / 2).toBeGreaterThan(region.topSeatTop + SEAT_HEIGHT * region.seatScale);
    expect(cy + rugHeight / 2).toBeLessThan(handTop);
    expect(cx - rugWidth / 2).toBeGreaterThan(region.leftSeatLeft);
    expect(cx + rugWidth / 2).toBeLessThan(region.rightSeatLeft);
  });
});

describe.each(SIDEWAYS)('a phone held sideways, %ix%i', (w, h) => {
  const stage = computeStageMetrics(w, h);
  const region = getStageRegion(stage);

  it('fills the window', () => {
    expect(stage.designWidth * stage.scale).toBeCloseTo(w, 0);
    expect(stage.designHeight * stage.scale).toBeCloseTo(h, 0);
  });

  it('leaves two rows of 44px buttons in the dock corner', () => {
    const padding = 4 + 12 + 20;
    const row = (region.dockHeight - padding - 14) / 2;
    expect(row * stage.scale).toBeGreaterThanOrEqual(44);
  });

  it('keeps the hand between the corners and the trick between the top seat and the hand', () => {
    expect(region.handWidth + 2 * LANDSCAPE_DOCK_SIDE).toBe(region.canvasW);
    const handTop = region.canvasH - region.handCardH + region.handOverlap;
    const seatBottom = region.topSeatTop + SEAT_HEIGHT * region.seatScale;
    expect(region.playgroundCenterY - seatBottom).toBeGreaterThan((region.cardH * region.playgroundScale) / 2);
    expect(handTop - region.playgroundCenterY).toBeGreaterThan((region.cardH * region.playgroundScale) / 2);
    expect(region.sideSeatY + (SEAT_HEIGHT * region.seatScale) / 2).toBeLessThan(region.canvasH - region.dockHeight);
  });
});

/** Discord on a computer with its chat open beside the game. */
it.each([[480, 300], [640, 400], [720, 480]])('a small Discord window, %ix%i, is filled to its edges', (w, h) => {
  const stage = computeStageMetrics(w, h);
  expect(stage.mode).toBe('landscape');
  expect(stage.designWidth * stage.scale).toBeCloseTo(w, 0);
  expect(Math.abs(stage.designHeight * stage.scale - h)).toBeLessThan(1);
});

describe.each([[320, 180], [400, 225], [160, 284]])("Discord's little window, %ix%i", (w, h) => {
  const stage = computeStageMetrics(w, h, true);
  const region = getStageRegion(stage);

  it('is filled, and shows the played cards bigger than the full table would', () => {
    expect(stage.designWidth * stage.scale).toBeCloseTo(w, 0);
    expect(Math.abs(stage.designHeight * stage.scale - h)).toBeLessThan(1);
    const full = computeStageMetrics(w, h);
    expect(region.playgroundScale * stage.scale).toBeGreaterThan(getStageRegion(full).playgroundScale * full.scale);
  });

  it('keeps every face inside the window', () => {
    const face = 63 * 1.08 * region.seatScale;
    expect(region.leftSeatLeft - face).toBeGreaterThan(0);
    expect(region.rightSeatLeft + face).toBeLessThan(region.canvasW);
    expect(region.topSeatTop + 175 * region.seatScale - face).toBeGreaterThan(0);
  });
});
