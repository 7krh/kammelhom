import type { Vec } from './cardMotion';

/** The server holds a taken trick for 460 ms: the cards close up, fly as one packet, hit the pile, and lie still. */
export const GATHER_MS = 150;
const LEAVES_AT = 100;
const FLY_MS = 250;
export const SWEEP_MS = 460;

const STEPS = 14;
/** A part of the way left for the skid after the hit. */
const SKID = 0.02;

/** A card looks the same after half a turn, so a packet never turns more than a quarter. */
export const quarterTurn = (deg: number) => ((((deg + 90) % 180) + 180) % 180) - 90;

interface Sweep {
  /** Where the cards close up, and how that packet lies. */
  from: Vec;
  fromRot: number;
  /** Its place on the pile. `rot` is how far the packet turns on the way. */
  to: Vec;
  rot: number;
  scale: number;
}

const place = (at: Vec, rot: number, scale: number, from: Vec) =>
  `translate(${at.x}px, ${at.y}px) rotate(${rot}deg) scale(${scale}) translate(${-from.x}px, ${-from.y}px)`;

/** The packet lying on its pile. */
export const onPile = (s: Sweep) => place(s.to, s.rot, s.scale, s.from);

/**
 * The packet turns face down in the air and is still moving at the hit; its shadow falls away and closes again.
 * Calm: the same way and time, flat.
 */
export function sweepFrames(s: Sweep, calm: boolean): { packet: Keyframe[]; faces: Keyframe[]; back: Keyframe[]; shadow: Keyframe[] } {
  const packet: Keyframe[] = [];
  const faces: Keyframe[] = [];
  const back: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const lean = calm ? 0 : s.rot < 0 ? -2.5 : 2.5;
  const turned = (width: number) =>
    `translate(${s.from.x}px, ${s.from.y}px) rotate(${s.fromRot}deg) scaleX(${width}) rotate(${-s.fromRot}deg) translate(${-s.from.x}px, ${-s.from.y}px)`;

  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const way = u ** 1.4 * (1.7 - 0.7 * u) * (calm ? 1 : 1 - SKID);
    const height = calm ? 0 : 4 * u * (1 - u);
    const at = { x: s.from.x + (s.to.x - s.from.x) * way, y: s.from.y + (s.to.y - s.from.y) * way };
    const rot = s.rot * way + lean * u ** 3;
    const size = (1 + (s.scale - 1) * way) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const flip = Math.cos(Math.PI * Math.min(1, Math.max(0, (u - 0.1) / 0.6)));
    const offset = (LEAVES_AT + u * FLY_MS) / SWEEP_MS;
    const easing = i === STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';
    packet.push({ transform: place(at, rot, size, s.from), offset, easing });
    faces.push({ transform: turned(Math.max(0, flip)), offset });
    back.push({ transform: turned(Math.max(0, -flip)), offset });
    shadow.push({
      opacity: calm ? 0 : Math.min(1, u * 6) * (0.65 - 0.25 * height),
      transform: place({ x: at.x + 3 + 24 * height, y: at.y + 4 + 38 * height }, rot, size, s.from),
      offset,
      easing,
    });
  }
  packet.unshift({ transform: packet[0].transform as string, offset: 0 });
  faces.unshift({ ...faces[0], offset: 0 });
  back.unshift({ ...back[0], offset: 0 });
  shadow.unshift({ ...shadow[0], offset: 0 });
  packet.push({ transform: onPile(s) });
  faces.push({ transform: turned(0) });
  back.push({ transform: turned(1) });
  shadow.push({ opacity: 0, transform: onPile(s) });
  return { packet, faces, back, shadow };
}
