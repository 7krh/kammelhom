/**
 * Shared helpers so cards travel between real on-screen places (hand, table, seats)
 * instead of appearing from fixed offsets.
 *
 * These short flights show who played what, so they also run when the OS asks for reduced motion;
 * decorative loops and entrances are the ones that setting switches off (see index.css).
 */
export type Vec = { x: number; y: number };

const ORIGIN_TTL_MS = 2500;
/** How a card lies on the screen: where, how wide (screen px) and how far turned (degrees). */
export interface CardPose {
  center: Vec;
  width: number;
  angle: number;
}

const origins = new Map<string, { at: number; pose: CardPose }>();

export const CARD_ID_ATTR = 'data-hand-card';

export function centerOf(el: Element): Vec {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Screen pixels per design pixel for anything inside the scaled reference stage. */
export function stageScaleOf(el: Element): number {
  const stage = el.closest<HTMLElement>('[data-testid="game-reference-stage"]');
  if (!stage || stage.offsetWidth === 0) return 1;
  return stage.getBoundingClientRect().width / stage.offsetWidth || 1;
}

let still = false;
/** While a table appears in the middle of a match, its cards lie where they are instead of flying there. */
export const holdStill = (on: boolean): void => void (still = on);
export const isStill = (): boolean => still;

let waiting: { read: () => () => void; cancelled: boolean }[] = [];

/**
 * Before the next paint: first every `read`, then everything they return. Cards that each measure and then
 * move make the browser lay the whole table out again for every card. Returns how to call it off.
 */
export function measureThenMove(read: () => () => void): () => void {
  if (still) return () => {};
  if (waiting.length === 0) {
    queueMicrotask(() => {
      const jobs = waiting.filter((job) => !job.cancelled);
      waiting = [];
      for (const move of jobs.map((job) => job.read())) move();
    });
  }
  const job = { read, cancelled: false };
  waiting.push(job);
  return () => {
    job.cancelled = true;
  };
}

/** Read from the live styles, so it is right in the middle of a transition or a drag too. */
function poseOf(el: HTMLElement): CardPose {
  const stage = el.closest('[data-testid="game-reference-stage"]');
  let m = new DOMMatrix();
  for (let e: HTMLElement | null = el; e && e !== stage; e = e.parentElement) {
    const { transform, rotate } = getComputedStyle(e);
    m = new DOMMatrix().rotate(parseFloat(rotate) || 0).multiply(new DOMMatrix(transform)).multiply(m);
  }
  return {
    center: centerOf(el),
    width: el.offsetWidth * Math.hypot(m.a, m.b) * stageScaleOf(el),
    angle: (Math.atan2(m.b, m.a) * 180) / Math.PI,
  };
}

/** Remembers how a hand card lies right now, so its table copy can start from there. */
export function rememberCardOrigin(cardId: string): void {
  const el = document.querySelector<HTMLElement>(`[${CARD_ID_ATTR}="${cardId}"]`);
  if (el) origins.set(cardId, { at: Date.now(), pose: poseOf(el) });
}

/** The same for a card another player had lying on the rug. */
export function rememberTableCard(cardId: string, place: Element): void {
  const el = place.querySelector<HTMLElement>('.card-dealt');
  if (el) origins.set(cardId, { at: Date.now(), pose: poseOf(el) });
}

export function getCardOrigin(cardId: string): CardPose | null {
  const hit = origins.get(cardId);
  if (!hit) return null;
  if (Date.now() - hit.at > ORIGIN_TTL_MS) {
    origins.delete(cardId);
    return null;
  }
  return hit.pose;
}

/** The VS screen covers the table this long. */
export const VS_INTRO_MS = 1350;
/** Dealing lets the last word of the bidding finish; the first deal of a match waits for the VS screen. */
const BREATH_MS = 420;
export const dealStartMs = (dealNumber: number): number => (dealNumber === 1 ? VS_INTRO_MS : BREATH_MS);

/** Baloot is dealt in packets: 3 cards to each player, then 2, then the last 3. Times in ms. */
const PACKET_GAP = 120;
const CARD_GAP = 20;
const SECOND_WAVE = 540;
const packets = (from: number) => [0, 1, 2, 3].map((i) => from + i * PACKET_GAP);

/** When each packet leaves the deck; one sound per packet. */
export const FIRST_DEAL_PACKETS_MS = [...packets(20), ...packets(SECOND_WAVE)];
export const REST_DEAL_PACKETS_MS = packets(BREATH_MS);
/** When the last card has landed. */
export const DEAL_FIRST_MS = 1240;
export const DEAL_REST_MS = 1160;

export function firstDealDelayMs(cardIndex: number, seatOrder: number): number {
  return cardIndex < 3
    ? FIRST_DEAL_PACKETS_MS[seatOrder] + cardIndex * CARD_GAP
    : FIRST_DEAL_PACKETS_MS[4 + seatOrder] + (cardIndex - 3) * CARD_GAP;
}

export function restDealDelayMs(cardIndex: number, seatOrder: number): number {
  return REST_DEAL_PACKETS_MS[seatOrder] + cardIndex * CARD_GAP;
}

/** Limited mode ends the round with the Sawa itself: its cards lie on the rug this long before the scores. */
export const SAWA_LOOK_MS = 2100;

/** How long a played card is in the air before it touches the table. */
export const FLIGHT_MS = { own: 280, other: 380 };
export const LANDING_AT = 0.88;
/** After the hit the card skids its last few pixels, straightens and lies still. */
export const SETTLE_MS = 110;
export const hitMs = (own: boolean): number => (own ? FLIGHT_MS.own : FLIGHT_MS.other) * LANDING_AT;

/** A part of the way left for the skid. */
const SKID = 0.03;
const STEPS = 12;

/**
 * The card and its shadow on the way from `from` to where they lie. It leaves fast and still moves at the hit, which is
 * when its sound is heard; the shadow is far away in the middle of the flight and closes under the card at the hit,
 * where it stays.
 * Calm: the same way and time, flat.
 */
export function throwFrames(from: Vec, scale: number, spin: number, own: boolean, calm: boolean): { card: Keyframe[]; shadow: Keyframe[]; ms: number } {
  const hit = hitMs(own);
  const ms = hit + SETTLE_MS;
  const card: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const lean = spin < 0 ? -2.5 : 2.5;
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const left = 1 - (1.4 * u - 0.4 * u * u) * (calm ? 1 : 1 - SKID);
    const height = calm ? 0 : 4 * u * (1 - u);
    const size = (1 + (scale - 1) * left) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const turn = spin * left + (calm ? 0 : lean * u ** 3);
    const offset = (u * hit) / ms;
    const easing = i === STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';
    card.push({ transform: `translate(${from.x * left}px, ${from.y * left}px) scale(${size}) rotate(${turn}deg)`, offset, easing });
    shadow.push({
      opacity: calm ? 0 : 0.65 - 0.25 * height - 0.65 * Math.max(0, 1 - u * 6),
      transform: `translate(${from.x * left + 3 + 24 * height}px, ${from.y * left + 4 + 38 * height}px) scale(${size}) rotate(${turn}deg)`,
      offset,
      easing,
    });
  }
  card.push({ transform: 'translate(0px, 0px) scale(1) rotate(0deg)' });
  shadow.push({ opacity: 1, transform: 'translate(0px, 0px) scale(1) rotate(0deg)' });
  return { card, shadow, ms };
}
