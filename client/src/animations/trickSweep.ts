import { SUN, curve } from './cardMotion';

/** The server holds a taken trick for 460 ms: the cards close up, fly as one packet, hit the pile, and lie still. */
export const GATHER_MS = 150;
const LEAVES_AT = 100;
const FLY_MS = 250;
/** By now every card has turned its back up, and the packet with its thick edge takes their place within this long. */
const SQUARED_AT = 140;
const SQUARE_MS = 40;
export const SWEEP_MS = 460;

const STEPS = 14;
const wayAt = curve(0.45, 0, 0.25, 1);

interface Sweep {
  /** Its place on the pile, from the middle of the rug where the cards close up. */
  x: number;
  y: number;
  rot: number;
  scale: number;
}

/** The packet lying on its pile. */
export const onPile = (s: Sweep) => `translate(${s.x}px, ${s.y}px) rotate(${s.rot}deg) scale(${s.scale})`;

/**
 * The cards turn over as they close up, fly as one packet and come down on the pile. Its shadow falls away and closes again.
 * Calm: the same way and time, flat.
 */
export function sweepFrames(s: Sweep, calm: boolean): { packet: Keyframe[]; cards: Keyframe[]; back: Keyframe[]; shadow: Keyframe[] } {
  const packet: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const lean = calm ? 0 : s.rot < 0 ? -2.5 : 2.5;

  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const way = wayAt(u);
    const height = calm ? 0 : 4 * u * (1 - u);
    const at = { x: s.x * way, y: s.y * way };
    const rot = s.rot * way + lean * u ** 3;
    const scale = (1 + (s.scale - 1) * way) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const offset = (LEAVES_AT + u * FLY_MS) / SWEEP_MS;
    const easing = i === STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';
    packet.push({ transform: onPile({ ...at, rot, scale }), offset, easing });
    shadow.push({
      opacity: calm ? 0 : Math.min(1, u * 6) * (0.65 - 0.25 * height),
      transform: onPile({ x: at.x + (5 + 45 * height) * SUN.x, y: at.y + (5 + 45 * height) * SUN.y, rot, scale }),
      offset,
      easing,
    });
  }
  packet.unshift({ transform: packet[0].transform as string, offset: 0 });
  shadow.unshift({ ...shadow[0], offset: 0 });
  packet.push({ transform: onPile(s) });
  shadow.push({ opacity: 0, transform: onPile(s) });
  const from = SQUARED_AT / SWEEP_MS;
  const to = (SQUARED_AT + SQUARE_MS) / SWEEP_MS;
  const back: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: from }, { opacity: 1, offset: to }, { opacity: 1 }];
  const cards: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: to }, { opacity: 0, offset: to }, { opacity: 0 }];
  return { packet, cards, back, shadow };
}
