/**
 * Single source of truth for Kammelhom's unified full-focus Phone (1020 wide, as tall as the
 * screen) and Desktop/Landscape (1420x1280) table geometry.
 *
 * Both layouts use a clean compact topbar + slide-out chat drawer (no permanent sidebar)
 * so the table, cards, and modals stay large, crisp, and dead-centered inside Discord.
 */

export type LayoutMode = 'phone' | 'tablet';

export interface StageDimensions {
  mode: LayoutMode;
  designWidth: number;
  designHeight: number;
  scale: number;
  containerWidth: number;
  containerHeight: number;
}

export const REFERENCE_STAGES: Record<LayoutMode, { width: number; height: number }> = {
  phone: { width: 1020, height: 1920 },
  tablet: { width: 1420, height: 1280 },
};

/**
 * Selects Phone Portrait (1080x1920) vs Desktop/Landscape (1680x1500) strictly from
 * container aspect ratio — never user-agent sniffing alone.
 */
export function selectLayoutMode(width: number, height: number): LayoutMode {
  if (width <= 0 || height <= 0) return 'tablet';
  return width / height < 1.05 ? 'phone' : 'tablet';
}

/** The phone stage grows with the screen between these heights, so tall phones have no empty bars. */
const PHONE_MIN_HEIGHT = 1800;
const PHONE_MAX_HEIGHT = 2320;

export function computeStageMetrics(width: number, height: number): StageDimensions {
  const mode = selectLayoutMode(width, height);
  const { width: designWidth } = REFERENCE_STAGES[mode];
  const designHeight =
    mode === 'phone' && width > 0
      ? Math.round(
          Math.min(PHONE_MAX_HEIGHT, Math.max(PHONE_MIN_HEIGHT, (designWidth * height) / width))
        )
      : REFERENCE_STAGES[mode].height;
  const scale = Math.min(width / designWidth, height / designHeight);
  return {
    mode,
    designWidth,
    designHeight,
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    containerWidth: width,
    containerHeight: height,
  };
}

/** Where each player's card lands around the table centre (phone design px, y down, degrees clockwise). */
export interface PlayedCardSlot {
  cssX: number;
  cssY: number;
  cssRotDeg: number;
}

export const PLAYED_CARD_SLOTS: Record<'bottom' | 'right' | 'top' | 'left', PlayedCardSlot> = {
  bottom: { cssX: -8, cssY: 134, cssRotDeg: 5 },
  right: { cssX: 142, cssY: 6, cssRotDeg: 96 },
  top: { cssX: 8, cssY: -134, cssRotDeg: 6 },
  left: { cssX: -138, cssY: -4, cssRotDeg: -84 },
};

export const BID_CARD_SLOT: PlayedCardSlot = { cssX: 0, cssY: 0, cssRotDeg: 0 };

/** Everything the table needs to place itself, for one stage size. */
export interface StageRegion {
  canvasW: number;
  canvasH: number;
  topbarHeight: number;
  playgroundCenterX: number;
  playgroundCenterY: number;
  rugWidth: number;
  rugHeight: number;
  seatScale: number;
  topSeatTop: number;
  leftSeatLeft: number;
  rightSeatLeft: number;
  bottomPanelLeft: number;
  bottomPanelWidth: number;
  dockHeight: number;
  /** How far the hand tucks behind the dock. */
  handOverlap: number;
  /** Scales the played cards and their spread together. */
  playgroundScale: number;
  cardW: number;
  cardH: number;
  handCardW: number;
  handCardH: number;
}

export const SEAT_WIDTH = 196;
export const SEAT_HEIGHT = 338;
export function getStageRegion(stage: Pick<StageDimensions, 'mode' | 'designWidth' | 'designHeight'>): StageRegion {
  const phone = stage.mode === 'phone';
  const canvasW = stage.designWidth;
  const canvasH = stage.designHeight;
  const base = phone
    ? {
        topbarHeight: 178,
        rugWidth: 716,
        rugHeight: 710,
        leftSeatLeft: 106,
        rightSeatLeft: 914,
        bottomPanelLeft: 0,
        bottomPanelWidth: 1020,
        dockHeight: 250,
        handOverlap: 28,
        seatScale: 1,
        playgroundScale: 1,
        handCardW: 256,
        handCardH: 380,
      }
    : {
        topbarHeight: 108,
        rugWidth: 760,
        rugHeight: 654,
        leftSeatLeft: 150,
        rightSeatLeft: 1270,
        bottomPanelLeft: 170,
        bottomPanelWidth: 1080,
        dockHeight: 202,
        handOverlap: 48,
        seatScale: 0.85,
        playgroundScale: 0.7,
        handCardW: 216,
        handCardH: 320,
      };
  const handTop = canvasH - base.dockHeight - base.handCardH + base.handOverlap;
  // Spare height on tall phones is shared between the gaps above and below the seats.
  const spare = phone ? canvasH - PHONE_MIN_HEIGHT : 0;
  const topSeatTop = base.topbarHeight + 12 + Math.round(spare * 0.14);
  return {
    ...base,
    canvasW,
    canvasH,
    cardW: 205,
    cardH: 304,
    topSeatTop,
    playgroundCenterX: canvasW / 2,
    playgroundCenterY: Math.round((topSeatTop + SEAT_HEIGHT * base.seatScale + handTop) / 2),
  };
}
