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
/** Its front edge stands up in the air (degrees), and is the last part to slap down, this long after the hit. */
const NOSE_UP = 34;
const NOSE_AT_HIT = 13;
const SLAP_MS = 45;

/**
 * The card, its shadow and the shade on its face, on the way from `from` to where they lie. It leaves fast and still moves
 * at the hit, which is when its sound is heard. In the air it leans back with its front edge up; its near edge touches
 * first and the rest slaps down. The shadow is far away in the middle, closes under the card at the hit and stays there.
 * Calm: the same way and time, flat.
 */
export function throwFrames(
  from: Vec,
  scale: number,
  spin: number,
  own: boolean,
  calm: boolean
): { card: Keyframe[]; shadow: Keyframe[]; shade: Keyframe[]; ms: number } {
  const hit = hitMs(own);
  const ms = hit + SETTLE_MS;
  const card: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const shade: Keyframe[] = [];
  const lean = spin < 0 ? -2.5 : 2.5;
  // Tips the edge that points along the way towards the player
  const far = Math.hypot(from.x, from.y) || 1;
  const axis = `${-from.y / far}, ${from.x / far}, 0`;
  const pose = (x: number, y: number, size: number, nose: number, turn: number) =>
    `translate(${x}px, ${y}px) perspective(900px) scale(${size}) rotate3d(${axis}, ${nose}deg) rotate(${turn}deg)`;
  const add = (at: number, left: number, height: number, size: number, nose: number, turn: number, opacity: number, easing = 'linear') => {
    const step = { offset: at / ms, easing };
    card.push({ ...step, transform: pose(from.x * left, from.y * left, size, nose, turn) });
    shadow.push({ ...step, opacity, transform: pose(from.x * left + 24 * height, from.y * left + 38 * height, size, nose, turn) });
    shade.push({ ...step, opacity: nose / NOSE_UP });
  };
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const left = 1 - (1.4 * u - 0.4 * u * u) * (calm ? 1 : 1 - SKID);
    const height = calm ? 0 : 4 * u * (1 - u);
    const size = (1 + (scale - 1) * left) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const nose = calm ? 0 : NOSE_UP * height ** 0.8 + NOSE_AT_HIT * u ** 4 * (1 - height);
    const opacity = calm ? 0 : 0.65 - 0.25 * height - 0.65 * Math.max(0, 1 - u * 6);
    add(u * hit, left, height, size, nose, spin * left + (calm ? 0 : lean * u ** 3), opacity, i === STEPS ? 'ease-in' : 'linear');
  }
  if (!calm) add(hit + SLAP_MS, SKID * 0.3, 0, 0.99, 0, lean * 0.5, 0.85, 'cubic-bezier(0.2, 0.7, 0.3, 1)');
  add(ms, 0, 0, 1, 0, 0, 1);
  return { card, shadow, shade, ms };
}

/** A dealt card is in the air until DEAL_HIT of this time, then it settles in the hand. */
const DEAL_MS = 340;
const DEAL_HIT = 0.74;
export const DEAL_LANDS_MS = DEAL_MS * DEAL_HIT;

/**
 * One card of a packet and the packet's shadow, from the dealer's pack to its place. The cards of a packet leave as one
 * bunch, `loose` degrees apart in the air, leaning the way they fly. Calm: the same way and time, flat.
 */
export function dealFrames(from: Vec, scale: number, spin: number, loose: number, calm: boolean): { card: Keyframe[]; shadow: Keyframe[]; ms: number } {
  const card: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const lean = Math.max(-26, Math.min(26, -from.x / 12));
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const left = 1 - (1.4 * u - 0.4 * u * u) * (calm ? 1 : 1 - SKID);
    const height = calm ? 0 : 4 * u * (1 - u);
    const size = (1 + (scale - 1) * left) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const turned = spin * left + (lean + loose) * height;
    const offset = u * DEAL_HIT;
    const easing = i === STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';
    card.push({ opacity: 1, transform: `translate(${from.x * left}px, ${from.y * left}px) scale(${size}) rotate(${turned}deg)`, offset, easing });
    shadow.push({
      opacity: calm ? 0 : 0.65 * height,
      transform: `translate(${from.x * left + 27 * height}px, ${from.y * left + 42 * height}px) scale(${size}) rotate(${turned}deg)`,
      offset,
      easing,
    });
  }
  // Until it leaves, the pack is all there is to see. While it waits, the last of two keyframes at 0 would count
  card.unshift({ ...card[0], opacity: 0 });
  card[1].offset = 0.001;
  card.push({ opacity: 1, transform: 'none' });
  shadow.push({ opacity: 0, transform: 'none' });
  return { card, shadow, ms: DEAL_MS };
}

/** Deals one card out of the dealer's pack, or off the middle of the rug, to where `el` lies turned by `rot`. */
export function dealFrom(el: HTMLElement, source: 'pack' | 'floor', rot: number, loose: number, delay: number, calm: boolean): Animation | null {
  const spot = document.querySelector<HTMLElement>(`[data-deal-from="${source}"]`);
  if (!spot) return null;
  const screen = el.getBoundingClientRect();
  // The box of a turned card is wider than the card
  const a = (rot * Math.PI) / 180;
  const scale = screen.width / (el.offsetWidth * Math.cos(a) + el.offsetHeight * Math.abs(Math.sin(a)));
  const from = centerOf(spot);
  const to = centerOf(el);
  const dx = (from.x - to.x) / scale;
  const dy = (from.y - to.y) / scale;
  const start = { x: dx * Math.cos(a) + dy * Math.sin(a), y: dy * Math.cos(a) - dx * Math.sin(a) };
  const { card, ms } = dealFrames(start, spot.getBoundingClientRect().width / (el.offsetWidth * scale), Number(spot.dataset.angle ?? 0) - rot, loose, calm);
  return el.animate(card, { duration: ms, delay, fill: 'backwards' });
}

/** The floor card leaves the pack this long before its sound starts, and hits the rug where the sound snaps. */
export const FLOOR_LEAD_MS = 260;
const FLOOR_HIT_MS = FLOOR_LEAD_MS + 167;
/** In the air it is cut across its way into this many strips, so the paper can bend. */
export const FLOOR_STRIPS = 6;
/** One strip begins to turn, needs this part of the way for it, and the last strip follows the first this much later. */
const TURN_FROM = 0.2;
const TURN_FOR = 0.62;
const TURN_LAG = 0.18;
const FLOOR_STEPS = 24;

/**
 * The floor card from the pack at `from` to the middle of the rug, turning over the way it travels. The edge next to
 * the dealer is picked up first and goes over the top, and the rest of the paper follows it. `length` is the card's
 * side along its way, `upright` when that is up or down the rug. Calm: the same way and time, flat, the back fades.
 */
export function floorFrames(from: Vec & { angle: number }, length: number, upright: boolean, calm: boolean) {
  const ms = FLOOR_HIT_MS + SETTLE_MS;
  const hitAt = FLOOR_HIT_MS / ms;
  const way = upright ? from.y : from.x;
  const spin = (way > 0) === upright ? -180 : 180;
  const size = length / FLOOR_STRIPS;
  const card: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const strips: Keyframe[][] = Array.from({ length: FLOOR_STRIPS }, () => []);
  /** One for each fold and both ends, so the shade runs smoothly over the strips. */
  const shades: Keyframe[][] = Array.from({ length: FLOOR_STRIPS + 1 }, () => []);
  for (let step = 0; step <= FLOOR_STEPS; step++) {
    const u = step / FLOOR_STEPS;
    const offset = u * hitAt;
    const left = 1 - (1.4 * u - 0.4 * u * u) * (calm ? 1 : 1 - SKID);
    const height = calm ? 0 : 4 * u * (1 - u);
    const scale = (1 - 0.22 * left) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const easing = step === FLOOR_STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';

    // Each strip hangs on the one before it
    const angles = strips.map((_, i) => {
      const late = (way > 0 ? i : FLOOR_STRIPS - 1 - i) / (FLOOR_STRIPS - 1);
      const v = Math.min(1, Math.max(0, (u - TURN_FROM - TURN_LAG * late) / TURN_FOR));
      return (spin * (1 - v * v * (2 - v)) * Math.PI) / 180;
    });
    let along = 0;
    let up = 0;
    const at = angles.map((a) => {
      const half = { along: (Math.cos(a) * size) / 2, up: ((upright ? 1 : -1) * Math.sin(a) * size) / 2 };
      const middle = { along: along + half.along, up: up + half.up };
      along += 2 * half.along;
      up += 2 * half.up;
      return middle;
    });
    const lowest = Math.min(0, up, ...at.map((p) => p.up));
    at.forEach((p, i) => {
      const a = angles[i];
      const move = p.along - along / 2 - (i + 0.5 - FLOOR_STRIPS / 2) * size;
      const z = p.up - lowest + 24 * height;
      strips[i].push({
        transform: upright ? `translate3d(0px, ${move}px, ${z}px) rotateX(${a}rad)` : `translate3d(${move}px, 0px, ${z}px) rotateY(${a}rad)`,
        offset,
      });
    });
    shades.forEach((shade, i) => {
      // The lamp is up and to the left
      const a = ((angles[i - 1] ?? angles[0]) + (angles[i] ?? angles[i - 1])) / 2;
      const light = Math.cos(a) + (upright ? 0.7 : -0.7) * Math.sin(a);
      shade.push({ opacity: Math.min(0.5, Math.max(0, 0.5 * (1 - light))), offset });
    });

    card.push({ transform: `translate(${from.x * left}px, ${from.y * left}px) scale(${scale}) rotate(${from.angle * left + (calm ? 0 : 2.5 * u ** 3)}deg)`, offset, easing });
    // A card standing on its edge still has a wide shadow: the lamp shines from the side
    const thin = calm ? 1 : Math.max(0.5, Math.abs(along) / length);
    shadow.push({
      opacity: calm ? 0 : 0.65 - 0.25 * height - 0.65 * Math.max(0, 1 - u * 6),
      transform: `translate(${from.x * left + 24 * height}px, ${from.y * left + 38 * height}px) rotate(${from.angle * left}deg) scale(${upright ? scale : scale * thin}, ${upright ? scale * thin : scale})`,
      offset,
      easing,
    });
  }
  card.push({ transform: 'translate(0px, 0px) scale(1) rotate(0deg)' });
  shadow.push({ opacity: 1, transform: 'translate(0px, 0px) rotate(0deg) scale(1)' });
  const fadeAt = calm ? (FLOOR_HIT_MS - 120) / ms : hitAt;
  const air: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: fadeAt }, { opacity: 0, offset: hitAt }, { opacity: 0 }];
  const rest: Keyframe[] = calm ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 0, offset: hitAt }, { opacity: 1, offset: hitAt }, { opacity: 1 }];
  return { card, shadow, strips, shades, air, rest, ms };
}
