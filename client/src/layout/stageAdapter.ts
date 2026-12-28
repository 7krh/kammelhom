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

/** Where a player's pile of won tricks lies: on the corner of the rug at their right hand, clear of the plates and the played cards. */
export function pilePoint(region: StageRegion, position: Position): { x: number; y: number } {
  const { playgroundCenterX: cx, playgroundCenterY: cy, seatScale } = region;
  const half = region.pileH / 2;
  const x = Math.min(region.rugWidth / 2 - half - 22 * seatScale, cx - region.leftSeatLeft - (SEAT_WIDTH / 2) * seatScale - half - 6);
  const y = region.rugHeight / 2 - half - 20 * seatScale;
  const right = position === 'bottom' || position === 'right';
  // A pile grows up the screen, so the upper ones begin a little lower
  const low = position === 'bottom' || position === 'left';
  return { x: right ? cx + x : cx - x, y: low ? cy + y : cy - y + 14 * seatScale };
}

const CARD_FACES: Record<Position, number> = { bottom: 0, right: -90, top: 180, left: 90 };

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
  const rot = CARD_FACES[position] + (n - (cards - 1) / 2) * step;
  const a = (rot * Math.PI) / 180;
  return { x: from.x + 122 * k * Math.sin(a), y: from.y - 122 * k * Math.cos(a), rot };
}

/** A hand thrown open on the middle of the rug: a wide, flat fan that everybody can read, leaning to the player it came from. */
export function openFan(region: StageRegion, position: Position, cards: number): { x: number; y: number; rot: number; width: number }[] {
  const width = Math.round(region.cardW * region.playgroundScale * 0.8);
  const cx = region.playgroundCenterX;
  const cy = region.playgroundCenterY + width * 0.18; // below what a side player says
  // Between the cards the two side players lay open
  const side = fanPoint(region, 'right', 0, 1).x - (region.fanW * 304) / 205 / 2;
  const room = 2 * (side - cx) - 8;
  const step = Math.min(width * 0.56, (room - width) / Math.max(1, cards - 1));
  const radius = width * 6;
  const lean = { bottom: 0, top: 0, left: 3, right: -3 }[position];
  return Array.from({ length: cards }, (_, n) => {
    const a = ((n - (cards - 1) / 2) * step) / radius;
    const tilt = (lean * Math.PI) / 180;
    const x = radius * Math.sin(a);
    const y = radius * (1 - Math.cos(a));
    return { x: cx + x * Math.cos(tilt) - y * Math.sin(tilt), y: cy + x * Math.sin(tilt) + y * Math.cos(tilt), rot: lean + (a * 180) / Math.PI, width };
  });
}

/**
 * How a player's projects lie: touching their owner, where no trick reaches, so it is clear whose they are.
 * The side players' rows stand on their own cards, or outside the seat when there is too little height.
 */
export function projectRow(region: StageRegion, position: Position, cards: number) {
  const { playgroundCenterX: cx, playgroundCenterY: cy, playgroundScale: ps, seatScale: k } = region;
  const width = Math.round(134 * k);
  const height = Math.round((width * region.cardH) / region.cardW);
  const side = position === 'left' || position === 'right';
  const out = position === 'left' || position === 'top' ? -1 : 1;
  const gaps = Math.max(1, cards - 1);
  const mid = (cards - 1) / 2;
  const bend = (n: number): number => (n - mid) ** 2 * 1.3 * k;
  const seatHalf = (SEAT_HEIGHT * k) / 2;
  const seatX = region.rightSeatLeft - cx;
  const onFan = region.sideSeatY - seatHalf - 2 * k;

  const above = (onFan - region.topbarHeight - 8 - width) / gaps;
  const beside = side && above < width * 0.32;
  const inner = position === 'top' ? 124 * k : Math.max(122 * ps, 106 * k);
  // Held sideways the viewer's row ends before the right player's plate
  const end = region.mode === 'landscape' && position === 'bottom' ? seatX - 104 * k : region.canvasW / 2 - 10;
  const room = side ? (beside ? width : above) : (end - inner - width) / gaps;
  const step = Math.min(width * 0.42, room);
  const length = width + (cards - 1) * step;

  const sideX = Math.min(seatX + (beside ? 122 * k + height / 2 : 0), region.canvasW / 2 - height / 2 - 10 - bend(0));
  const sideEnd = beside ? region.sideSeatY + seatHalf : onFan;
  const lineY =
    position === 'top'
      ? region.topSeatTop + (SEAT_HEIGHT - 62) * k - height / 2
      : cy + Math.min(168 * k + height / 2, handTop(region) - cy - height / 2 + 16);

  /** The nth card, a little bent like a row swept out by hand. */
  const at = (n: number): { x: number; y: number; rot: number } => {
    const rot = CARD_FACES[position] + (n - mid) * 2.5;
    // The left player's row grows down, toward the player
    const along = width / 2 + (position === 'left' ? cards - 1 - n : n) * step;
    if (side) return { x: cx + out * (sideX + bend(n)), y: sideEnd - along, rot };
    return { x: cx + out * (inner + along), y: lineY + out * bend(n), rot };
  };
  /** Where the name goes: at the owner's end of the row and never on a card's face. `from` is the part of it that is at x. */
  const name = (nameW: number): { x: number; y: number; from: number } => {
    const half = (nameW * k) / 2;
    const edge = region.canvasW / 2 - half - 10;
    // On the backs of the owner's cards
    if (side) return { x: cx + out * Math.min(seatX, edge), y: region.sideSeatY - seatHalf + 54 * k, from: 0.5 };
    if (position === 'top') return { x: cx - 108 * k, y: lineY + height / 2 + 34 * k, from: 1 };
    return region.mode === 'phone'
      ? { x: cx + Math.min(inner + length / 2, edge), y: lineY + height / 2 + bend(0) + 38 * k, from: 0.5 }
      : { x: cx + inner + length + 20 * k, y: handTop(region) - 26 * k, from: 0 };
  };
  return { width, height, at, name };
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
    pileW: Math.round(92 * base.seatScale),
    pileH: Math.round(136 * base.seatScale),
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
