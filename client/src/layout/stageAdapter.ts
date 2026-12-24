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
 * Discord and small laptops leave a computer's window short. There the stage gives up empty space, so that
 * cards and buttons stay as big as in a browser on a full screen: this scale, down to this stage height.
 */
const TABLET_MIN_HEIGHT = 990;
const FULL_SCREEN_SCALE = 0.77;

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
      : mode === 'tablet'
        ? Math.round(
            Math.min(
              reference.height,
              Math.max(TABLET_MIN_HEIGHT, height / Math.min(FULL_SCREEN_SCALE, width / designWidth))
            )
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
  cssRotDeg: number;
}

type Position = 'bottom' | 'right' | 'top' | 'left';

/** Each card lies toward its player, all with the same slight tilt. */
export const CARD_SLOTS: Record<Position, PlayedCardSlot> = {
  bottom: { cssX: -7, cssY: 146, cssRotDeg: 9 },
  right: { cssX: 141, cssY: -7, cssRotDeg: -81 },
  top: { cssX: 0, cssY: -126, cssRotDeg: 9 },
  left: { cssX: -141, cssY: 7, cssRotDeg: 99 },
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
  /** Room for the hand between the dock's edges, or between its two halves held sideways. */
  handWidth: number;
  cardW: number;
  cardH: number;
  handCardW: number;
  handCardH: number;
  /** Won tricks lie in a small pile. */
  pileW: number;
  pileH: number;
  /** Projects and Sawa are held out in a fan of these. */
  fanW: number;
}

/** Where the viewer's hand begins. Held sideways it stands beside the dock instead of on it. */
export function handTop(region: StageRegion): number {
  const dock = region.mode === 'landscape' ? 0 : region.dockHeight;
  return region.canvasH - dock - region.handCardH + region.handOverlap;
}

/** Where a player's pile of won tricks lies: beside the seat, or in the gap above the viewer's hand. */
export function pilePoint(region: StageRegion, position: Position): { x: number; y: number } {
  const { playgroundCenterX: cx, playgroundCenterY: cy, seatScale } = region;
  if (position === 'bottom') {
    const gap = (cy + region.rugHeight / 2 + handTop(region)) / 2;
    return { x: cx, y: Math.min(gap, handTop(region) + 10 - region.pileH / 2) };
  }
  if (position === 'top') return { x: cx, y: region.topSeatTop + (SEAT_HEIGHT + 44) * seatScale };
  const y = cy + 11 * seatScale;
  return position === 'left'
    ? { x: region.leftSeatLeft + 137 * seatScale, y }
    : { x: region.rightSeatLeft - 137 * seatScale, y };
}

const FAN_FACES: Record<Position, number> = { bottom: 0, right: -90, top: 180, left: 90 };

/** The nth of the cards a player holds out toward the table, fanned from behind their nameplate. */
export function fanPoint(region: StageRegion, position: Position, n: number, cards: number): { x: number; y: number; rot: number } {
  const k = region.seatScale;
  const plateY = (SEAT_HEIGHT - 68) * k;
  const from =
    position === 'bottom'
      ? { x: region.playgroundCenterX, y: handTop(region) + 80 * k }
      : position === 'top'
      ? { x: region.playgroundCenterX, y: region.topSeatTop + plateY }
      : {
          x: position === 'left' ? region.leftSeatLeft : region.rightSeatLeft,
          y: region.sideSeatY - (SEAT_HEIGHT * k) / 2 + plateY,
        };
  const step = Math.min(22, 120 / Math.max(1, cards - 1));
  const rot = FAN_FACES[position] + (n - (cards - 1) / 2) * step;
  const a = (rot * Math.PI) / 180;
  return { x: from.x + 122 * k * Math.sin(a), y: from.y - 122 * k * Math.cos(a), rot };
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
  /** 0 for the full desktop stage, 1 for the shortest. */
  const tight =
    stage.mode === 'tablet'
      ? (REFERENCE_STAGES.tablet.height - canvasH) / (REFERENCE_STAGES.tablet.height - TABLET_MIN_HEIGHT)
      : 0;
  const base = phone
    ? {
        topbarHeight: 178,
        rugWidth: 715,
        bottomPanelLeft: 0,
        bottomPanelWidth: 1020,
        dockHeight: 250,
        handOverlap: 106,
        seatScale: 1,
        handCardW: 300,
        handCardH: 445,
        handWidth: 1020,
        topGap: 25,
        bottomGap: 92,
      }
    : landscape
    ? {
        topbarHeight: 90,
        rugWidth: 640,
        bottomPanelLeft: 0,
        bottomPanelWidth: canvasW,
        dockHeight: 246,
        handOverlap: 112,
        seatScale: 0.72,
        handCardW: 214,
        handCardH: 318,
        handWidth: canvasW - 2 * LANDSCAPE_DOCK_SIDE,
        topGap: 6,
        bottomGap: 36,
      }
    : {
        topbarHeight: 108,
        rugWidth: 640,
        bottomPanelLeft: 170,
        bottomPanelWidth: 1080,
        dockHeight: 202 - 20 * tight,
        handOverlap: 90 + 46 * tight,
        seatScale: 0.74,
        handCardW: 206,
        handCardH: 306,
        handWidth: 1080,
        topGap: 14 - 24 * tight,
        bottomGap: 58 - 36 * tight,
      };
  const { topGap, bottomGap, ...sizes } = base;
  // Held sideways the hand stands beside the dock and runs off the bottom edge instead.
  const handTop = canvasH - (landscape ? 0 : base.dockHeight) - base.handCardH + base.handOverlap;
  // Spare height on tall phones is shared between the gaps above and below the seats.
  const spare = phone ? canvasH - PHONE_MIN_HEIGHT : 0;
  const topSeatTop = base.topbarHeight + (landscape ? -54 : phone ? 6 + Math.round(spare * 0.1) : -10 - 62 * tight);
  const topSeatBottom = topSeatTop + SEAT_HEIGHT * base.seatScale;
  const room = handTop - topSeatBottom;
  const rugHeight = Math.min(715, Math.floor(room - topGap - bottomGap));
  const playgroundCenterX = canvasW / 2;
  const playgroundCenterY = Math.round(topSeatBottom + ((room - rugHeight) * topGap) / (topGap + bottomGap) + rugHeight / 2);
  // The side seats sit on the edges of the rug
  const sideSeatX = base.rugWidth / 2 + 47 * base.seatScale;
  return {
    ...sizes,
    rugHeight,
    mode: stage.mode,
    canvasW,
    canvasH,
    cardW: 205,
    cardH: 304,
    pileW: Math.round(52 * base.seatScale),
    pileH: Math.round(77 * base.seatScale),
    fanW: Math.round(114 * base.seatScale),
    // The four cards of a trick reach this far together
    playgroundScale: Math.min(1, rugHeight / (landscape ? 590 : 680 - 90 * tight)),
    topSeatTop,
    playgroundCenterX,
    playgroundCenterY,
    leftSeatLeft: playgroundCenterX - sideSeatX,
    rightSeatLeft: playgroundCenterX + sideSeatX,
    sideSeatY: playgroundCenterY - 47 * base.seatScale,
  };
}
