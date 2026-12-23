import { useEffect, useRef } from 'react';

interface Motion {
  ms: number;
  loop?: boolean;
  easing?: string;
  /** Says something, so it also plays with reduced motion. */
  always?: boolean;
  frames: Keyframe[];
}

const SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';

const MOTIONS = {
  /** Star behind a winning or special card: slow turn. */
  cardRays: {
    ms: 6000,
    loop: true,
    frames: [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
  },
  /** Soft light around the same card: breathes. */
  cardGlow: {
    ms: 1800,
    loop: true,
    easing: 'ease-in-out',
    frames: [
      { opacity: 0.55, transform: 'scale(0.97)' },
      { opacity: 1, transform: 'scale(1.03)' },
      { opacity: 0.55, transform: 'scale(0.97)' },
    ],
  },
  /** VS badge: stamped onto the screen. */
  stamp: {
    ms: 520,
    easing: SPRING,
    frames: [
      { opacity: 0, transform: 'scale(1.9) rotate(-10deg)' },
      { opacity: 1, transform: 'scale(0.94) rotate(2deg)', offset: 0.6 },
      { opacity: 1, transform: 'none' },
    ],
  },
  /** Called on the rug as the cards land, then out of the way so they can be read. */
  sawaWord: {
    ms: 1150,
    always: true,
    frames: [
      { opacity: 0, transform: 'scale(1.9) rotate(-9deg)', easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
      { opacity: 1, transform: 'scale(0.93) rotate(-4deg)', offset: 0.13, easing: 'ease-out' },
      { opacity: 1, transform: 'scale(1) rotate(-4deg)', offset: 0.22 },
      { opacity: 1, transform: 'scale(1) rotate(-4deg)', offset: 0.78, easing: 'ease-in' },
      { opacity: 0, transform: 'scale(1.12) rotate(-4deg)' },
    ],
  },
  kabootWin: {
    ms: 1300,
    easing: SPRING,
    frames: [
      { opacity: 0, transform: 'translateY(90px) scale(0.5)' },
      { opacity: 1, transform: 'translateY(-14px) scale(1.12)', offset: 0.35 },
      { opacity: 1, transform: 'scale(1)', offset: 0.6 },
      { opacity: 1, transform: 'scale(1.04)' },
    ],
  },
  kabootLoss: {
    ms: 1200,
    easing: 'ease-in',
    frames: [
      { opacity: 0, transform: 'translateY(-120px)' },
      { opacity: 1, transform: 'translateY(0) rotate(0deg)', offset: 0.35 },
      { opacity: 1, transform: 'translateY(6px) rotate(-4deg)', offset: 0.6 },
      { opacity: 0.9, transform: 'translateY(10px) rotate(-4deg)' },
    ],
  },
  rays: {
    ms: 1000,
    easing: 'ease-out',
    frames: [
      { opacity: 0, transform: 'scale(0.3)' },
      { opacity: 0.9, transform: 'scale(1.05)' },
    ],
  },
  resultIn: {
    ms: 600,
    easing: SPRING,
    frames: [
      { opacity: 0, transform: 'translateY(28px) scale(0.8)' },
      { opacity: 1, transform: 'none' },
    ],
  },
} satisfies Record<string, Motion>;

export type MotionName = keyof typeof MOTIONS;

/** Plays one of the motions above on an element for as long as `active` is true. */
export function useMotion<T extends HTMLElement = HTMLDivElement>(
  name: MotionName,
  active = true,
  speed = 1
) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !active || typeof el.animate !== 'function') return;
    const m: Motion = MOTIONS[name];
    const reduced = !m.always && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced && m.loop) return;
    const anim = el.animate(m.frames, {
      duration: reduced ? 1 : m.ms / speed,
      iterations: m.loop ? Infinity : 1,
      easing: m.easing ?? 'linear',
      fill: 'forwards',
    });
    return () => anim.cancel();
  }, [name, active, speed]);

  return ref;
}
