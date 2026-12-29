import React, { useLayoutEffect, useRef } from 'react';
import { soundEngine } from '../audio/sounds';
import { isCalm } from './useMotion';

export const STEP_MS = 45;
const MOST_STEPS = 14;
/** In how many steps a number counts over this distance. */
export const countSteps = (distance: number): number => Math.min(MOST_STEPS, Math.abs(distance));

/** A number that counts from its old value to the new one. `done` shows the new one at once. */
export const CountUp: React.FC<{
  from: number;
  to: number;
  delayMs?: number;
  done?: boolean;
  /** Only one of the numbers that count together is heard. */
  silent?: boolean;
  format?: (n: number) => string;
}> = ({ from, to, delayMs = 0, done = false, silent = false, format = String }) => {
  const ref = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current!;
    const steps = countSteps(to - from);
    if (done || steps === 0 || isCalm()) {
      el.textContent = format(to);
      return;
    }
    el.textContent = format(from);
    let step = 0;
    let id = window.setTimeout(function next() {
      step += 1;
      el.textContent = format(Math.round(from + ((to - from) * step) / steps));
      if (!silent) soundEngine.playCount(step, steps, to < from);
      if (step < steps) id = window.setTimeout(next, STEP_MS);
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [from, to, delayMs, done]);

  return (
    <>
      <span ref={ref} aria-hidden="true" className="tabular-nums" />
      <span className="sr-only">{format(to)}</span>
    </>
  );
};
