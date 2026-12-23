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

/** Where each player's card lands around the table centre (unscaled playground px, y down). */
export interface PlayedCardSlot {
  cssX: number;
  cssY: number;
}

export type PlayedCardSlots = Record<'bottom' | 'right' | 'top' | 'left', PlayedCardSlot>;

/** Played cards stand upright in a cross, so no card hides the corner of another. */
const cross = (x: number, y: number): PlayedCardSlots => ({
  bottom: { cssX: 0, cssY: y },
  right: { cssX: x, cssY: 0 },
  top: { cssX: 0, cssY: -y },
  left: { cssX: -x, cssY: 0 },
});

/** Held sideways there is no height for a cross: the trick lies in a row. */
const ROW: PlayedCardSlots = {
  bottom: { cssX: 109, cssY: 0 },
  right: { cssX: 327, cssY: 0 },
  top: { cssX: -109, cssY: 0 },
  left: { cssX: -327, cssY: 0 },
};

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
  /** The one size of everything lying in front of a player: won tricks, projects and Sawa. */
  smallW: number;
  smallH: number;
}

type Position = 'bottom' | 'right' | 'top' | 'left';

/** Where the viewer's hand begins. Held sideways it stands beside the dock instead of on it. */
export function handTop(region: StageRegion): number {
  const dock = region.mode === 'landscape' ? 0 : region.dockHeight;
  return region.canvasH - dock - region.handCardH + region.handOverlap;
}

/** Neighbouring small cards show this much of each other. */
export const smallStep = (region: StageRegion): number => Math.round(region.smallW * 0.43);
export const smallRowWidth = (region: StageRegion, cards: number): number => region.smallW + (cards - 1) * smallStep(region);

/**
 * The middle of a row of small cards, this wide, right in front of a player: centred on them, at their
 * edge of the rug.
 */
export function frontPoint(region: StageRegion, position: 'bottom' | 'right' | 'top' | 'left', width: number): { x: number; y: number } {
  const { playgroundCenterX: cx, playgroundCenterY: cy } = region;
  if (position === 'left' || position === 'right') {
    const out = region.rugWidth / 2 + (region.mode === 'phone' ? 6 : -10) - width / 2;
    return { x: position === 'left' ? cx - out : cx + out, y: cy };
  }
  const out = region.rugHeight / 2 + 6 - region.smallH / 2;
  return { x: cx, y: position === 'top' ? cy - out : cy + out };
}

export const SEAT_WIDTH = 196;
export const SEAT_HEIGHT = 280;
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
        rugHeight: 860,
        leftSeatLeft: 106,
        rightSeatLeft: 914,
        bottomPanelLeft: 0,
        bottomPanelWidth: 1020,
        dockHeight: 250,
        handOverlap: 28,
        seatScale: 1,
        smallW: 70,
        playgroundScale: 0.8,
        handCardW: 256,
        handCardH: 380,
        cardSlots: cross(199, 140),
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
        seatScale: 0.85,
        smallW: 52,
        playgroundScale: 0.5,
        handCardW: 214,
        handCardH: 318,
        cardSlots: ROW,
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
        smallW: 70,
        playgroundScale: 0.6,
        handCardW: 206,
        handCardH: 306,
        cardSlots: cross(217, 84),
        tapLabelY: -40,
        handWidth: 1080,
      };
  // Held sideways the hand stands beside the dock and runs off the bottom edge instead.
  const handTop = canvasH - (landscape ? 0 : base.dockHeight) - base.handCardH + base.handOverlap;
  // Spare height on tall phones is shared between the gaps above and below the seats.
  const spare = phone ? canvasH - PHONE_MIN_HEIGHT : 0;
  const topSeatTop = base.topbarHeight + (landscape ? -50 : phone ? 12 + Math.round(spare * 0.14) : -8);
  const topSeatBottom = topSeatTop + SEAT_HEIGHT * base.seatScale;
  const playgroundCenterY = Math.round((topSeatBottom + handTop) / 2);
  return {
    ...base,
    // The rug lies between the players, not under them.
    rugHeight: Math.min(base.rugHeight, Math.floor(handTop - topSeatBottom - 28)),
    mode: stage.mode,
    canvasW,
    canvasH,
    cardW: 205,
    cardH: 304,
    smallH: Math.round((base.smallW * 304) / 205),
    topSeatTop,
    playgroundCenterX: canvasW / 2,
    playgroundCenterY,
    // Held sideways the dock's corners reach up beside the rug
    sideSeatY: landscape ? 282 : playgroundCenterY,
  };
}
