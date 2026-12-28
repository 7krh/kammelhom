/** The server holds a taken trick for 460 ms: the cards close up, fly as one packet, hit the pile, and lie still. */
export const GATHER_MS = 150;
const LEAVES_AT = 100;
const FLY_MS = 250;
export const SWEEP_MS = 460;

const STEPS = 14;
/** A part of the way left for the skid after the hit. */
const SKID = 0.02;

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
 * The packet turns face down in the air and is still moving at the hit; its shadow falls away and closes again.
 * Calm: the same way and time, flat.
 */
export function sweepFrames(s: Sweep, calm: boolean): { packet: Keyframe[]; faces: Keyframe[]; back: Keyframe[]; shadow: Keyframe[] } {
  const packet: Keyframe[] = [];
  const faces: Keyframe[] = [];
  const back: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const lean = calm ? 0 : s.rot < 0 ? -2.5 : 2.5;
  const turned = (width: number) => `scaleX(${width})`;

  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const way = u ** 1.4 * (1.7 - 0.7 * u) * (calm ? 1 : 1 - SKID);
    const height = calm ? 0 : 4 * u * (1 - u);
    const at = { x: s.x * way, y: s.y * way };
    const rot = s.rot * way + lean * u ** 3;
    const scale = (1 + (s.scale - 1) * way) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const flip = Math.cos(Math.PI * Math.min(1, Math.max(0, (u - 0.1) / 0.6)));
    const offset = (LEAVES_AT + u * FLY_MS) / SWEEP_MS;
    const easing = i === STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';
    packet.push({ transform: onPile({ ...at, rot, scale }), offset, easing });
    faces.push({ transform: turned(Math.max(0, flip)), offset });
    back.push({ transform: turned(Math.max(0, -flip)), offset });
    shadow.push({
      opacity: calm ? 0 : Math.min(1, u * 6) * (0.65 - 0.25 * height),
      transform: onPile({ x: at.x + 3 + 24 * height, y: at.y + 4 + 38 * height, rot, scale }),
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
