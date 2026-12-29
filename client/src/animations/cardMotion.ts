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

/** How a card of the viewer's hand lies right now, in stage px. Null if it is not there. */
export function handCardPose(cardId: string): (Vec & { width: number; rot: number }) | null {
  const el = document.querySelector<HTMLElement>(`[${CARD_ID_ATTR}="${cardId}"]`);
  const stage = el?.closest('[data-testid="game-reference-stage"]')?.getBoundingClientRect();
  if (!el || !stage) return null;
  const { center, width, angle } = poseOf(el);
  const scale = stageScaleOf(el);
  return { x: (center.x - stage.left) / scale, y: (center.y - stage.top) / scale, width: width / scale, rot: angle };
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

/** The shorter way round. */
export const turn = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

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
/** After the hit the floor card straightens and lies still. */
export const SETTLE_MS = 110;
export const hitMs = (own: boolean): number => (own ? FLIGHT_MS.own : FLIGHT_MS.other) * LANDING_AT;

/** A part of the way of a dealt card left for the skid. */
const SKID = 0.03;
const STEPS = 12;
/** The way every shadow falls: the low sun stands up left, as in the pictures of the camp (the kit's light_top). */
export const SUN = { x: 0.79, y: 0.62 };

/** Its front edge stands up in the air (degrees), and is the last part to slap down, this long after the hit. */
const NOSE_UP = 34;
const NOSE_AT_HIT = 13;
const SLAP_MS = 45;

/** How much of the way is done at `t` of the time (0 to 1), as CSS cubic-bezier(x1, y1, x2, y2). */
export function curve(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (t) => {
    let low = 0;
    let high = 1;
    for (let i = 0; i < 20; i++) {
      const s = (low + high) / 2;
      if (at(x1, x2, s) < t) low = s;
      else high = s;
    }
    return at(y1, y2, low);
  };
}
const wayAt = curve(0.3, 0.5, 0.25, 1);

/**
 * The card, its shadow and the shade on its face, on the way from `from` to where they lie. It comes down at `hit` (ms),
 * which is when its sound is heard, and lies still at `ms`. `lift`: how much bigger it looks at the top of its way.
 * `top`: how far away (px) and how dark its shadow is there; cards thrown together have a lighter one each.
 * In the air it leans back with its front edge up; its near edge touches
 * first and the rest slaps down. The shadow is far away in the middle, closes under the card at the hit and stays there.
 * Calm: the same way and time, flat.
 */
export function throwFrames(
  from: Vec,
  scale: number,
  spin: number,
  hit: number,
  ms: number,
  calm: boolean,
  lift = 0.14,
  top = { far: 62, dark: 0.75 }
): { card: Keyframe[]; shadow: Keyframe[]; shade: Keyframe[]; ms: number } {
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
    shadow.push({ ...step, opacity, transform: pose(from.x * left + top.far * SUN.x * height, from.y * left + top.far * SUN.y * height, size, nose, turn) });
    shade.push({ ...step, opacity: nose / NOSE_UP });
  };
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const left = 1 - wayAt((u * hit) / ms);
    const height = calm ? 0 : 4 * u * (1 - u);
    const size = (1 + (scale - 1) * left) * (1 + lift * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const nose = calm ? 0 : NOSE_UP * height ** 0.8 + NOSE_AT_HIT * u ** 4 * (1 - height);
    const opacity = calm ? 0 : 0.65 + (top.dark - 0.65) * height - 0.65 * Math.max(0, 1 - u * 6);
    add(u * hit, left, height, size, nose, spin * left + (calm ? 0 : lean * u ** 3), opacity, i === STEPS ? 'ease-in' : 'linear');
  }
  const slap = hit + Math.min(SLAP_MS, (ms - hit) * 0.7);
  if (!calm) add(slap, 1 - wayAt(slap / ms), 0, 0.99, 0, lean * 0.5, 0.85, 'cubic-bezier(0.2, 0.7, 0.3, 1)');
  add(ms, 0, 0, 1, 0, 0, 1);
  return { card, shadow, shade, ms };
}

/** Tips the edge that points along the way towards the player. `from`: where the card comes from. */
const tipAxis = (from: Vec): string => {
  const far = Math.hypot(from.x, from.y) || 1;
  return `${-from.y / far}, ${from.x / far}, 0`;
};

const gatherAt = curve(0.45, 0, 0.25, 1);

/**
 * An open card on its way to a pile: picked up at `start`, it comes down on the pile at the end. `to` is seen from where it lies,
 * with how far it turns and how big it is there. Calm: the same way and time, flat.
 */
export function gatherFrames(to: Vec & { turn: number; scale: number }, start: number, ms: number, calm: boolean): { card: Keyframe[]; shadow: Keyframe[] } {
  const card: Keyframe[] = [{ transform: 'none' }];
  const shadow: Keyframe[] = [{ transform: 'none', opacity: 1 }];
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const way = gatherAt(u);
    const height = calm ? 0 : 4 * u * (1 - u);
    const pose = `scale(${(1 + (to.scale - 1) * way) * (1 + 0.2 * height)}) rotate(${to.turn * way}deg)`;
    const offset = (start + u * (ms - start)) / ms;
    card.push({ transform: `translate(${to.x * way}px, ${to.y * way}px) ${pose}`, offset });
    shadow.push({
      transform: `translate(${to.x * way + 45 * SUN.x * height}px, ${to.y * way + 45 * SUN.y * height}px) ${pose}`,
      opacity: calm ? 0 : 1 - 0.55 * height - 0.35 * u,
      offset,
    });
  }
  return { card, shadow };
}

/** A dealt card is in the air until DEAL_HIT of this time, then it settles in the hand. */
const DEAL_MS = 340;
const DEAL_HIT = 0.74;
/** How far the front edge of a dealt card stands up in the middle of its way (degrees). */
const DEAL_NOSE = 28;

/**
 * One of the viewer's cards and its shadow, from the pack to its place in the fan (turned by `-spin`), leaning the way it flies
 * with its front edge up. Calm: the same way and time, flat.
 */
export function dealFrames(from: Vec, scale: number, spin: number, calm: boolean): { card: Keyframe[]; shadow: Keyframe[]; ms: number } {
  const card: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const lean = Math.max(-26, Math.min(26, -from.x / 12));
  const axis = tipAxis(from);
  // The sun, seen from the turned place in the fan
  const a = (-spin * Math.PI) / 180;
  const sun = { x: SUN.x * Math.cos(a) + SUN.y * Math.sin(a), y: SUN.y * Math.cos(a) - SUN.x * Math.sin(a) };
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const left = 1 - (1.4 * u - 0.4 * u * u) * (calm ? 1 : 1 - SKID);
    const height = calm ? 0 : 4 * u * (1 - u);
    const size = (1 + (scale - 1) * left) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const pose = `perspective(1100px) scale(${size}) rotate3d(${axis}, ${DEAL_NOSE * height ** 0.8}deg) rotate(${spin * left + lean * height}deg)`;
    const offset = u * DEAL_HIT;
    // Its shadow gets narrow while the card turns over (dealTurn in index.css)
    const turned = Math.min(1, Math.max(0, (offset - 0.34) / 0.5));
    const wide = Math.max(0.3, Math.abs(Math.cos(Math.PI * turned * turned * (3 - 2 * turned))));
    const easing = i === STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';
    card.push({ opacity: 1, transform: `translate(${from.x * left}px, ${from.y * left}px) ${pose}`, offset, easing });
    shadow.push({
      opacity: 0.62 * height,
      transform: `translate(${from.x * left + 90 * sun.x * height}px, ${from.y * left + 90 * sun.y * height}px) ${pose} scaleX(${wide})`,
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

/** A card dealt to another player is this wide as it leaves and at the seat, as a part of a card on the rug. */
export const DEALT_AWAY = { from: 0.7, to: 0.39 };
const AWAY_MS = 300;
const awayAt = curve(0.3, 0.5, 0.4, 1);
/** It comes off the pack as large as the pack, and has its own size after this part of the time. */
const PEEL = 0.25;

/** A card dealt to another player: it flies to the seat, turning and getting smaller, and is gone behind the cards held there. `pack`: how wide the pack is. */
export function dealAwayFrames(to: Vec, from: number, spin: number, calm: boolean, pack = from): { card: Keyframe[]; shadow: Keyframe[]; ms: number } {
  const card: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const axis = tipAxis({ x: -to.x, y: -to.y });
  for (let i = 0; i <= STEPS; i++) {
    const offset = i / STEPS;
    const way = awayAt(offset);
    const height = calm ? 0 : 4 * way * (1 - way);
    const size = from + (DEALT_AWAY.to - from) * way + (calm ? 0 : (pack - from) * Math.max(0, 1 - offset / PEEL) ** 2);
    const turned = `perspective(900px) scale(${size}) rotate3d(${axis}, ${NOSE_UP * height ** 0.8}deg) rotate(${spin * way}deg)`;
    const opacity = 1 - awayAt(Math.max(0, (offset - 0.82) / 0.18));
    card.push({ opacity, transform: `translate(${to.x * way}px, ${to.y * way}px) ${turned}`, offset });
    shadow.push({ opacity: 0.65 * height, transform: `translate(${to.x * way + 45 * SUN.x * height}px, ${to.y * way + 45 * SUN.y * height}px) ${turned}`, offset });
  }
  // Until it leaves, the pack is all there is to see. While it waits, the last of two keyframes at 0 would count
  card.unshift({ ...card[0], opacity: 0 });
  card[1].offset = 0.001;
  return { card, shadow, ms: AWAY_MS };
}

/** The cards a player holds give way when a packet of `count` cards comes in `along` (its way), and close again. */
export function fanCatches(fan: Element, along: Vec, delay: number, count: number): Animation {
  const far = Math.hypot(along.x, along.y) || 1;
  const push = 3 + 2 * count;
  return fan.animate(
    [
      { transform: 'none', easing: 'ease-out' },
      { transform: `translate(${(along.x / far) * push}px, ${(along.y / far) * push}px) rotate(${(along.x / far) * 2}deg)`, offset: 0.3, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
      { transform: 'none' },
    ],
    // The first card of the packet is behind the fan by now
    { duration: 50 + SETTLE_MS + 40, delay: delay + AWAY_MS * 0.62 }
  );
}

/** Deals one card out of the middle of the rug, where the pack and the floor card lie, to where `el` lies turned by `rot`, and `under`, its shadow, with it. */
export function dealFrom(el: HTMLElement, under: HTMLElement | null, rot: number, delay: number, calm: boolean): Animation[] {
  const spot = document.querySelector<HTMLElement>('[data-deal-from]');
  if (!spot) return [];
  const screen = el.getBoundingClientRect();
  // The box of a turned card is wider than the card
  const a = (rot * Math.PI) / 180;
  const scale = screen.width / (el.offsetWidth * Math.cos(a) + el.offsetHeight * Math.abs(Math.sin(a)));
  const from = centerOf(spot);
  const to = centerOf(el);
  const dx = (from.x - to.x) / scale;
  const dy = (from.y - to.y) / scale;
  const start = { x: dx * Math.cos(a) + dy * Math.sin(a), y: dy * Math.cos(a) - dx * Math.sin(a) };
  const { card, shadow, ms } = dealFrames(start, spot.getBoundingClientRect().width / (el.offsetWidth * scale), -rot, calm);
  const timing: KeyframeAnimationOptions = { duration: ms, delay, fill: 'backwards' };
  return [el.animate(card, timing), ...(under && !calm ? [under.animate(shadow, timing)] : [])];
}

/** A card that changes its place in the hand is drawn up out of the fan, goes over the others and slides down into its new gap. */
export const SORT_MS = 420;
interface FanPlace { x: number; y: number; rot: number; zIndex: number }
export function sortFrames(from: FanPlace, to: FanPlace, height: number): Keyframe[] {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const u = step / STEPS;
    // Up first, then across, then down
    const w = Math.min(1, Math.max(0, (u - 0.12) / 0.76));
    const way = w * w * (3 - 2 * w);
    const up = Math.sin(Math.PI * u) ** 0.8 * height;
    const at = (a: number, b: number) => a + (b - a) * way;
    return {
      offset: u,
      transform: `translate(${at(from.x, to.x)}px, ${at(from.y, to.y) - up}px) rotate(${at(from.rot, to.rot)}deg)`,
      // Over everything until it stands clear, then behind its new neighbours
      zIndex: u < 0.33 ? from.zIndex + 20 : to.zIndex,
    };
  });
}

/** The floor card leaves the pack when its sound starts, and hits the rug where the sound snaps. */
export const FLOOR_SNAP_MS = 167;
/** In the air it is cut across its way into this many strips, so the paper can bend. */
export const FLOOR_STRIPS = 6;
/** One strip begins to turn, needs this part of the way for it, and the last strip follows the first this much later. */
const TURN_FROM = 0.2;
const TURN_FOR = 0.62;
const TURN_LAG = 0.18;
const FLOOR_STEPS = 24;

/**
 * The floor card is picked off the pack in the middle of the rug by its right edge, which goes over the top while the
 * rest of the paper follows it, and comes down on the same place. Calm: flat, the back fades.
 */
export function floorFrames(width: number, calm: boolean) {
  const ms = FLOOR_SNAP_MS + SETTLE_MS;
  const hitAt = FLOOR_SNAP_MS / ms;
  const size = width / FLOOR_STRIPS;
  const card: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const strips: Keyframe[][] = Array.from({ length: FLOOR_STRIPS }, () => []);
  /** One for each fold and both ends, so the shade runs smoothly over the strips. */
  const shades: Keyframe[][] = Array.from({ length: FLOOR_STRIPS + 1 }, () => []);
  for (let step = 0; step <= FLOOR_STEPS; step++) {
    const u = step / FLOOR_STEPS;
    const offset = u * hitAt;
    const height = calm ? 0 : 4 * u * (1 - u);
    const scale = (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const easing = step === FLOOR_STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';

    // Each strip hangs on the one before it
    const angles = strips.map((_, i) => {
      const late = (FLOOR_STRIPS - 1 - i) / (FLOOR_STRIPS - 1);
      const v = Math.min(1, Math.max(0, (u - TURN_FROM - TURN_LAG * late) / TURN_FOR));
      return -Math.PI * (1 - v * v * (2 - v));
    });
    let along = 0;
    let up = 0;
    const at = angles.map((a) => {
      const half = { along: (Math.cos(a) * size) / 2, up: (-Math.sin(a) * size) / 2 };
      const middle = { along: along + half.along, up: up + half.up };
      along += 2 * half.along;
      up += 2 * half.up;
      return middle;
    });
    const lowest = Math.min(0, up, ...at.map((p) => p.up));
    at.forEach((p, i) => {
      const move = p.along - along / 2 - (i + 0.5 - FLOOR_STRIPS / 2) * size;
      const z = p.up - lowest + 24 * height;
      strips[i].push({ transform: `translate3d(${move}px, 0px, ${z}px) rotateY(${angles[i]}rad)`, offset });
    });
    shades.forEach((shade, i) => {
      // The sun is up and to the left
      const a = ((angles[i - 1] ?? angles[0]) + (angles[i] ?? angles[i - 1])) / 2;
      const light = Math.cos(a) - 0.7 * Math.sin(a);
      shade.push({ opacity: Math.min(0.5, Math.max(0, 0.5 * (1 - light))), offset });
    });

    card.push({ transform: `scale(${scale}) rotate(${calm ? 0 : 2.5 * u ** 3}deg)`, offset, easing });
    // A card standing on its edge still has a wide shadow: the sun shines from the side
    const thin = calm ? 1 : Math.max(0.5, Math.abs(along) / width);
    shadow.push({
      opacity: calm ? 0 : 0.65 - 0.25 * height - 0.65 * Math.max(0, 1 - u * 6),
      transform: `translate(${45 * SUN.x * height}px, ${45 * SUN.y * height}px) scale(${scale * thin}, ${scale})`,
      offset,
      easing,
    });
  }
  card.push({ transform: 'scale(1) rotate(0deg)' });
  shadow.push({ opacity: 1, transform: 'translate(0px, 0px) scale(1, 1)' });
  const fadeAt = calm ? (FLOOR_SNAP_MS - 120) / ms : hitAt;
  const air: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: fadeAt }, { opacity: 0, offset: hitAt }, { opacity: 0 }];
  const rest: Keyframe[] = calm ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 0, offset: hitAt }, { opacity: 1, offset: hitAt }, { opacity: 1 }];
  return { card, shadow, strips, shades, air, rest, ms };
}
