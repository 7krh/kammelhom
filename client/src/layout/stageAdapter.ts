/**
 * Single source of truth for Kammelhom's unified full-focus Phone (1020 wide, as tall as the
 * screen) and Desktop/Landscape (1420x1280) table geometry.
 *
 * Both layouts use a clean compact topbar + slide-out chat drawer (no permanent sidebar)
 * so the table, cards, and modals stay large, crisp, and dead-centered inside Discord.
 */

export type LayoutMode = 'phone' | 'tablet' | 'landscape';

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
  landscape: { width: 1420, height: 800 },
};

/** Wide windows shorter than this get the sideways-phone stage. */
const LANDSCAPE_BELOW = 500;

/**
 * Selects Phone Portrait, Desktop/Tablet or a phone held sideways from the container's
 * size — never user-agent sniffing alone.
 */
export function selectLayoutMode(width: number, height: number): LayoutMode {
  if (width <= 0 || height <= 0) return 'tablet';
  if (width / height < 1.05) return 'phone';
  return height < LANDSCAPE_BELOW && width / height > 1.4 ? 'landscape' : 'tablet';
}

/** The phone stage grows with the screen between these heights, so tall phones have no empty bars. */
const PHONE_MIN_HEIGHT = 1800;
const PHONE_MAX_HEIGHT = 2320;

/** Past this width the hand and the actions beside it would drift too far apart. */
const LANDSCAPE_MAX_WIDTH = 2000;

export function computeStageMetrics(width: number, height: number): StageDimensions {
  const mode = selectLayoutMode(width, height);
  const reference = REFERENCE_STAGES[mode];
  const designWidth =
    mode === 'landscape'
      ? Math.round(
          Math.min(LANDSCAPE_MAX_WIDTH, Math.max(reference.width, (reference.height * width) / height))
        )
      : reference.width;
  const designHeight =
    mode === 'phone' && width > 0
      ? Math.round(
          Math.min(PHONE_MAX_HEIGHT, Math.max(PHONE_MIN_HEIGHT, (designWidth * height) / width))
        )
      : reference.height;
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

/** Where each player's card lands around the table centre (unscaled playground px, y down, degrees clockwise). */
export interface PlayedCardSlot {
  cssX: number;
  cssY: number;
  cssRotDeg: number;
}

export type PlayedCardSlots = Record<'bottom' | 'right' | 'top' | 'left', PlayedCardSlot>;

const PLAYED_CARD_SLOTS: PlayedCardSlots = {
  bottom: { cssX: -8, cssY: 134, cssRotDeg: 5 },
  right: { cssX: 142, cssY: 6, cssRotDeg: 96 },
  top: { cssX: 8, cssY: -134, cssRotDeg: 6 },
  left: { cssX: -138, cssY: -4, cssRotDeg: -84 },
};

/** Held sideways there is width to spare and little height: the trick opens into a row. */
const LANDSCAPE_CARD_SLOTS: PlayedCardSlots = {
  bottom: { cssX: -82, cssY: 20, cssRotDeg: 5 },
  right: { cssX: 268, cssY: 8, cssRotDeg: 96 },
  top: { cssX: 82, cssY: -20, cssRotDeg: 6 },
  left: { cssX: -268, cssY: -8, cssRotDeg: -84 },
};

export const BID_CARD_SLOT: PlayedCardSlot = { cssX: 0, cssY: 0, cssRotDeg: 0 };

/** Everything the table needs to place itself, for one stage size. */
export interface StageRegion {
  mode: LayoutMode;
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
  /** Centre of the two side seats. */
  sideSeatY: number;
  bottomPanelLeft: number;
  bottomPanelWidth: number;
  dockHeight: number;
  /** How far the hand tucks behind the dock. */
  handOverlap: number;
  /** Scales the played cards and their spread together. */
  playgroundScale: number;
  cardSlots: PlayedCardSlots;
  /** Moves the take-the-trick label off the cards it would cover. */
  tapLabelY: number;
  /** Room for the hand between the dock's edges, or between its two halves held sideways. */
  handWidth: number;
  cardW: number;
  cardH: number;
  handCardW: number;
  handCardH: number;
}

type Position = 'bottom' | 'right' | 'top' | 'left';

/** Where the viewer's hand begins. Held sideways it stands beside the dock instead of on it. */
export function handTop(region: StageRegion): number {
  const dock = region.mode === 'landscape' ? 0 : region.dockHeight;
  return region.canvasH - dock - region.handCardH + region.handOverlap;
}

/**
 * The middle of a box of this size lying right in front of a player: centred on them, against their edge
 * of the rug. Won tricks, projects and Sawa all lie here.
 */
export function frontPoint(region: StageRegion, position: Position, width: number, height: number): { x: number; y: number } {
  const { playgroundCenterX: cx, playgroundCenterY: cy } = region;
  if (position === 'left' || position === 'right') {
    const out = region.rugWidth / 2 + (region.mode === 'phone' ? 6 : -14) - width / 2;
    return { x: position === 'left' ? cx - out : cx + out, y: cy };
  }
  // The seat above and the hand below end a little outside the rug, and held sideways well inside it
  const top = region.topSeatTop + SEAT_HEIGHT * region.seatScale + 4;
  const bottom = handTop(region) - 4;
  return { x: cx, y: position === 'top' ? top + height / 2 : bottom - height / 2 };
}

export const PILE_CARD_W = 56;
export const PILE_CARD_H = 83;

/** Where a player's won tricks lie, in stage px. */
export function pilePoint(region: StageRegion, position: Position): { x: number; y: number } {
  const lying = position === 'top' || position === 'bottom';
  const p = frontPoint(region, position, lying ? PILE_CARD_H : PILE_CARD_W, lying ? 66 : PILE_CARD_H);
  // Held sideways the trick fills the height of the rug, so these two lie beside it
  if (lying && region.mode === 'landscape') p.x += position === 'top' ? -150 : 150;
  return p;
}

export const SEAT_WIDTH = 196;
export const SEAT_HEIGHT = 338;
/** Held sideways the dock splits into two corners of this width, with the hand between them. */
export const LANDSCAPE_DOCK_SIDE = 364;

export function getStageRegion(stage: Pick<StageDimensions, 'mode' | 'designWidth' | 'designHeight'>): StageRegion {
  const phone = stage.mode === 'phone';
  const landscape = stage.mode === 'landscape';
  const canvasW = stage.designWidth;
  const canvasH = stage.designHeight;
  const base = phone
    ? {
        topbarHeight: 178,
        rugWidth: 600,
        rugHeight: 760,
        leftSeatLeft: 106,
        rightSeatLeft: 914,
        bottomPanelLeft: 0,
        bottomPanelWidth: 1020,
        dockHeight: 250,
        handOverlap: 28,
        seatScale: 1,
        playgroundScale: 0.88,
        handCardW: 256,
        handCardH: 380,
        cardSlots: PLAYED_CARD_SLOTS,
        tapLabelY: 20,
        handWidth: 1020,
      }
    : landscape
    ? {
        topbarHeight: 90,
        rugWidth: 860,
        rugHeight: 500,
        leftSeatLeft: Math.round(canvasW * 0.13),
        rightSeatLeft: Math.round(canvasW * 0.87),
        bottomPanelLeft: 0,
        bottomPanelWidth: canvasW,
        dockHeight: 246,
        handOverlap: 92,
        seatScale: 1,
        playgroundScale: 0.78,
        handCardW: 214,
        handCardH: 318,
        cardSlots: LANDSCAPE_CARD_SLOTS,
        tapLabelY: -175,
        handWidth: canvasW - 2 * LANDSCAPE_DOCK_SIDE,
      }
    : {
        topbarHeight: 108,
        rugWidth: 860,
        rugHeight: 654,
        leftSeatLeft: 150,
        rightSeatLeft: 1270,
        bottomPanelLeft: 170,
        bottomPanelWidth: 1080,
        dockHeight: 202,
        handOverlap: 68,
        seatScale: 0.85,
        playgroundScale: 0.62,
        handCardW: 216,
        handCardH: 320,
        cardSlots: PLAYED_CARD_SLOTS,
        tapLabelY: -40,
        handWidth: 1080,
      };
  // Held sideways the hand stands beside the dock and runs off the bottom edge instead.
  const handTop = canvasH - (landscape ? 0 : base.dockHeight) - base.handCardH + base.handOverlap;
  // Spare height on tall phones is shared between the gaps above and below the seats.
  const spare = phone ? canvasH - PHONE_MIN_HEIGHT : 0;
  // On wide screens the top player's cards slip under the top bar, which leaves the trick its height.
  const topSeatTop = base.topbarHeight + (landscape ? -104 : phone ? 12 + Math.round(spare * 0.14) : -60);
  const topSeatBottom = topSeatTop + SEAT_HEIGHT * base.seatScale;
  const playgroundCenterY = Math.round((topSeatBottom + handTop) / 2);
  return {
    ...base,
    // The rug lies between the players, not under them. Held sideways there is no height for that.
    rugHeight: landscape ? base.rugHeight : Math.min(base.rugHeight, Math.floor(handTop - topSeatBottom - 28)),
    mode: stage.mode,
    canvasW,
    canvasH,
    cardW: 205,
    cardH: 304,
    topSeatTop,
    playgroundCenterX: canvasW / 2,
    playgroundCenterY,
    sideSeatY: landscape ? base.topbarHeight + 8 + SEAT_HEIGHT / 2 : playgroundCenterY - 40,
  };
}
