/**
 * Single source of truth for Kammelhom's unified full-focus Phone (1020 wide, as tall as the
 * screen) and Desktop/Landscape (1420x1180) table geometry.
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
  /** Discord's little window: the same table seen from closer, without its buttons. */
  pip?: boolean;
}

export const REFERENCE_STAGES: Record<LayoutMode, { width: number; height: number }> = {
  phone: { width: 1020, height: 1920 },
  tablet: { width: 1420, height: 1180 },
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

/** Held sideways the stage grows down too, so a small Discord window has no empty bars. */
const LANDSCAPE_MAX_HEIGHT = 1015;

/** Past this width the hand and the actions beside it would drift too far apart. */
const LANDSCAPE_MAX_WIDTH = 2000;

/** The little window's stage is this wide, so everything on it is about half as big again. */
const PIP_WIDTH = { phone: 620, landscape: 900 };

function pipMetrics(width: number, height: number): StageDimensions {
  const mode = width / height < 1.05 ? 'phone' : 'landscape';
  const designWidth = PIP_WIDTH[mode];
  const [least, most] = mode === 'phone' ? [820, 1340] : [500, 660];
  const designHeight = Math.round(Math.min(most, Math.max(least, (designWidth * height) / width)));
  const scale = Math.min(width / designWidth, height / designHeight);
  return { mode, designWidth, designHeight, scale, containerWidth: width, containerHeight: height, pip: true };
}

export function computeStageMetrics(width: number, height: number, pip = false): StageDimensions {
  if (pip && width > 0 && height > 0) return pipMetrics(width, height);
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
      : mode === 'landscape'
      ? Math.round(Math.min(LANDSCAPE_MAX_HEIGHT, Math.max(reference.height, (reference.width * height) / width)))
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

/** From the middle of that fan to the middle of each card, before `seatScale`. */
export const FAN_RADIUS = 122;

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
  return { x: from.x + FAN_RADIUS * k * Math.sin(a), y: from.y - FAN_RADIUS * k * Math.cos(a), rot };
}

export const SEAT_WIDTH = 196;
export const SEAT_HEIGHT = 338;

/** The nth of the card backs another player holds behind their face, as SeatBadge draws them. */
export function heldPoint(region: StageRegion, position: Position, n: number, cards: number): { x: number; y: number; rot: number; width: number } {
  const k = region.seatScale;
  const rot = (position === 'left' ? -1 : 1) * (n - (cards - 1) / 2) * Math.min(7, 34 / Math.max(1, cards - 1));
  const a = (rot * Math.PI) / 180;
  const x = position === 'top' ? region.playgroundCenterX : position === 'left' ? region.leftSeatLeft : region.rightSeatLeft;
  const top = position === 'top' ? region.topSeatTop : region.sideSeatY - (SEAT_HEIGHT * k) / 2;
  return { x: x + 133 * k * Math.sin(a), y: top + (239 - 133 * Math.cos(a)) * k, rot, width: 138 * k };
}
/** Held sideways the dock splits into two corners of this width, with the hand between them. */
export const LANDSCAPE_DOCK_SIDE = 364;

/** The same places as on the full table, only closer together. The partner's face hangs between the two scores. */
function pipRegion({ mode, designWidth: canvasW, designHeight: canvasH }: Pick<StageDimensions, 'mode' | 'designWidth' | 'designHeight'>): StageRegion {
  const phone = mode === 'phone';
  const seatScale = phone ? 1.04 : 1;
  const topbarHeight = phone ? 92 : 84;
  const dockHeight = phone ? 96 : 0;
  const handCardW = phone ? 196 : 170;
  const handCardH = Math.round(handCardW * 1.483);
  /** How much of my cards shows */
  const peek = phone ? 190 : 104;
  // A face is 175 below the top of its seat
  const topFace = phone ? topbarHeight + 84 : 70;
  const top = topFace + 63 * seatScale;
  const room = canvasH - dockHeight - peek - top;
  const playgroundCenterY = Math.round(top + room / 2 + (phone ? 30 : 10));
  const playgroundScale = Math.min(phone ? 0.86 : 0.72, (room - (phone ? 60 : 0)) / 560);
  const sideX = phone ? 86 : 104;
  return {
    mode, canvasW, canvasH, topbarHeight, dockHeight, seatScale, handCardW, handCardH, playgroundCenterY, playgroundScale,
    playgroundCenterX: canvasW / 2,
    rugWidth: phone ? 540 : 600,
    rugHeight: phone ? Math.min(700, Math.round(room * 0.92)) : room + 60,
    topSeatTop: Math.round(topFace - 175 * seatScale),
    leftSeatLeft: sideX,
    rightSeatLeft: canvasW - sideX,
    sideSeatY: playgroundCenterY - (phone ? 200 : 40),
    bottomPanelLeft: 0,
    bottomPanelWidth: canvasW,
    handOverlap: handCardH - peek,
    handWidth: phone ? canvasW - 24 : canvasW - 270, // inside the yellow edge of my turn
    cardW: 205,
    cardH: 304,
    pileW: 58,
    pileH: 86,
    fanW: Math.round(114 * seatScale),
  };
}

export function getStageRegion(stage: Pick<StageDimensions, 'mode' | 'designWidth' | 'designHeight' | 'pip'>): StageRegion {
  if (stage.pip) return pipRegion(stage);
  const phone = stage.mode === 'phone';
  const landscape = stage.mode === 'landscape';
  const canvasW = stage.designWidth;
  const canvasH = stage.designHeight;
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
        dockHeight: 202,
        handOverlap: 106,
        seatScale: 0.74,
        handCardW: 206,
        handCardH: 306,
        handWidth: 1080,
        topGap: 2,
        bottomGap: 36,
      };
  const { topGap, bottomGap, ...sizes } = base;
  // Held sideways the hand stands beside the dock and runs off the bottom edge instead.
  const handTop = canvasH - (landscape ? 0 : base.dockHeight) - base.handCardH + base.handOverlap;
  // Spare height on tall phones is shared between the gaps above and below the seats.
  const spare = phone ? canvasH - PHONE_MIN_HEIGHT : 0;
  const topSeatTop = base.topbarHeight + (landscape ? -54 : phone ? 6 + Math.round(spare * 0.1) : -36);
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
    playgroundScale: Math.min(1, rugHeight / (landscape ? 590 : phone ? 680 : 640)),
    topSeatTop,
    playgroundCenterX,
    playgroundCenterY,
    leftSeatLeft: playgroundCenterX - sideSeatX,
    rightSeatLeft: playgroundCenterX + sideSeatX,
    sideSeatY: playgroundCenterY - 47 * base.seatScale,
  };
}
