import { SUN, curve } from './cardMotion';

/** The server holds a taken trick for 460 ms: the cards close up under the winner's, are turned over in one flight, hit the pile, and lie still. */
export const GATHER_MS = 130;
const LEAVES_AT = 100;
const FLY_MS = 250;
export const PILE_HIT_MS = LEAVES_AT + FLY_MS;
/** By now the four lie squared up, and the solid packet takes their place. */
const SQUARED_AT = 130;
const CALM_FADE_MS = 40;
export const SWEEP_MS = 460;

const STEPS = 20;
const wayAt = curve(0.45, 0, 0.25, 1);
/** It is turned over on this part of the way, so it comes down flat. */
const TURN = { from: 0.06, to: 0.74 };
const turnAt = curve(0.4, 0.1, 0.5, 1);

export interface Sweep {
  /** Its place on the pile, from the middle of the rug where the cards close up. */
  x: number;
  y: number;
  rot: number;
  scale: number;
  /** How the winner's card lies: the others close up under it as it is. */
  fromRot: number;
}

/** The packet lying on its pile. */
export const onPile = (s: Pick<Sweep, 'x' | 'y' | 'rot' | 'scale'>) => `translate(${s.x}px, ${s.y}px) rotate(${s.rot}deg) scale(${s.scale})`;

/** How the packet goes over: the shortest turn to its place, and end over end the way it flies. */
export function turnOf(s: Sweep): { rot: number; axis: 'X' | 'Y'; dir: 1 | -1 } {
  // A back may lie either way up, so it never has to turn more than a quarter
  const rot = s.rot + 180 * Math.round((s.fromRot - s.rot) / 180);
  const mid = (((s.fromRot + rot) / 2) * Math.PI) / 180;
  const along = s.x * Math.cos(mid) + s.y * Math.sin(mid);
  const across = s.y * Math.cos(mid) - s.x * Math.sin(mid);
  return Math.abs(along) > Math.abs(across)
    ? { rot, axis: 'Y', dir: along > 0 ? 1 : -1 }
    : { rot, axis: 'X', dir: across > 0 ? -1 : 1 };
}

/** The packet turned over, `thick` deep. The side that faces up always lies at the same height. */
export const turned = (axis: 'X' | 'Y', deg: number, thick: number) => `perspective(1100px) translateZ(${-thick / 2}px) rotate${axis}(${deg}deg)`;

/**
 * The packet flies to the pile and is turned over on the way. Its shadow falls away, narrows as it stands on edge, and closes again.
 * Calm: the same way and time, flat, and the back fades in.
 */
export function sweepFrames(s: Sweep, thick: number, calm: boolean): Record<'packet' | 'turn' | 'cards' | 'block' | 'shadow', Keyframe[]> {
  const packet: Keyframe[] = [];
  const turn: Keyframe[] = [];
  const shadow: Keyframe[] = [];
  const { rot: endRot, axis, dir } = turnOf(s);
  const lean = calm ? 0 : endRot < s.fromRot ? -2.5 : 2.5;

  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const way = wayAt(u);
    const height = calm ? 0 : 4 * u * (1 - u);
    const at = { x: s.x * way, y: s.y * way };
    const rot = s.fromRot + (endRot - s.fromRot) * way + lean * u ** 3;
    const scale = (1 + (s.scale - 1) * way) * (1 + 0.14 * height) * (calm ? 1 : 1 - 0.03 * u ** 6);
    const over = calm ? 1 : turnAt(Math.min(1, Math.max(0, (u - TURN.from) / (TURN.to - TURN.from))));
    const narrow = Math.max(0.2, Math.abs(Math.cos(over * Math.PI)));
    const offset = (LEAVES_AT + u * FLY_MS) / SWEEP_MS;
    const easing = i === STEPS ? 'cubic-bezier(0.2, 0.7, 0.3, 1)' : 'linear';
    packet.push({ transform: onPile({ ...at, rot, scale }), offset, easing });
    turn.push({ transform: turned(axis, dir * 180 * over, thick), offset });
    shadow.push({
      opacity: calm ? 0 : Math.min(1, u * 6) * (0.65 - 0.25 * height),
      transform: `${onPile({ x: at.x + (5 + 45 * height) * SUN.x, y: at.y + (5 + 45 * height) * SUN.y, rot, scale })} scale${axis === 'Y' ? 'X' : 'Y'}(${narrow})`,
      offset,
      easing,
    });
  }
  for (const frames of [packet, turn, shadow]) frames.unshift({ ...frames[0], offset: 0, easing: 'linear' });
  packet.push({ transform: onPile({ ...s, rot: endRot }) });
  turn.push({ transform: turned(axis, dir * 180, thick) });
  shadow.push({ opacity: 0, transform: onPile({ ...s, rot: endRot }) });
  const from = SQUARED_AT / SWEEP_MS;
  const to = from + (calm ? CALM_FADE_MS / SWEEP_MS : 0);
  const block: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: from }, { opacity: 1, offset: to }, { opacity: 1 }];
  // They lie as they were thrown, while the packet around them is turned like the winner's card already
  const transform = `rotate(${-s.fromRot}deg)`;
  const cards: Keyframe[] = [1, 1, 0, 0].map((opacity, i) => ({ opacity, transform, offset: [0, to, to, 1][i] }));
  return { packet, turn, cards, block, shadow };
}

/** The pile is pressed down and pushed along a little at the hit, and lies still with the packet. */
export function giveFrames(s: Pick<Sweep, 'x' | 'y'>): Keyframe[] {
  const far = Math.hypot(s.x, s.y) || 1;
  return [
    { transform: 'none', easing: 'cubic-bezier(0.3, 0.6, 0.5, 1)' },
    { transform: `translate(${(s.x / far) * 4}px, ${(s.y / far) * 4}px) scale(0.96)`, offset: 0.35, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
    { transform: 'none' },
  ];
}
