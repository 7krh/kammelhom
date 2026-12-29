import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const LAST_SECONDS = 5;

/** Somebody who comes back with three seconds left sees the last five as they are by then: their animations start this much earlier. */
export const lateBy = (deadlineAt: number | null): string => `${Math.min(0, (deadlineAt ?? 0) - Date.now() - LAST_SECONDS * 1000)}ms`;

/** True for the last five seconds before the deadline. */
export function useLastSeconds(deadlineAt: number | null): boolean {
  const [last, setLast] = useState(false);
  useEffect(() => {
    setLast(false);
    if (!deadlineAt) return;
    const id = window.setTimeout(() => setLast(true), Math.max(0, deadlineAt - LAST_SECONDS * 1000 - Date.now()));
    return () => window.clearTimeout(id);
  }, [deadlineAt]);
  return last && deadlineAt !== null;
}

interface CircularTimerProps {
  deadlineAt: number | null;
  totalSec: number;
  size?: number;
}

/** Turned by this much, a half of the cord shows only what is left of it. The two halves burn one after the other. */
const turned = (deg: number, offset: number) => ({ transform: `rotate(${deg}deg)`, offset });

/** A small dish of coals with a cord around its rim. The cord burns away with the time and cools behind the spark; in the last seconds the coals glow. */
export const CircularTimer: React.FC<CircularTimerProps> = ({
  deadlineAt,
  totalSec,
  size = 96,
}) => {
  const clockRef = useRef<HTMLDivElement | null>(null);
  const secondsUntil = () => Math.max(0, Math.ceil(((deadlineAt ?? 0) - Date.now()) / 1000));
  const [secondsLeft, setSecondsLeft] = useState(secondsUntil);

  // The number re-renders once a second; the browser burns the cord by itself.
  useEffect(() => {
    if (!deadlineAt) return;
    let id = 0;
    const tick = () => {
      setSecondsLeft(secondsUntil());
      const left = deadlineAt - Date.now();
      if (left > 0) id = window.setTimeout(tick, (left % 1000) + 5);
    };
    tick();
    return () => window.clearTimeout(id);
  }, [deadlineAt]);

  useEffect(() => {
    if (!deadlineAt || !clockRef.current) return;
    const left = Math.max(0, deadlineAt - Date.now());
    const from = 360 * Math.min(1, left / Math.max(1000, totalSec * 1000));
    const half = from > 180 ? (from - 180) / from : 0;
    const wayOf: Record<string, number[]> = {
      right: [Math.min(from, 180) - 180, Math.min(from, 180) - 180, -180],
      left: [Math.max(from, 180) - 360, -180, -180],
      spark: [from, Math.min(from, 180), 0],
    };
    const timing = { duration: left, easing: `steps(${Math.max(1, Math.ceil(left / 33))})`, fill: 'forwards' as const };
    const running = Array.from(clockRef.current.querySelectorAll<HTMLElement>('[data-burn]')).map((el) => {
      const [part, back] = el.dataset.burn!.split(' ');
      const way = wayOf[part].map((deg) => (back ? -deg : deg));
      return el.animate([turned(way[0], 0), turned(way[1], half), turned(way[2], 1)], timing);
    });
    return () => running.forEach((a) => a.cancel());
  }, [deadlineAt, totalSec]);

  const almostOut = secondsLeft <= LAST_SECONDS;
  // On the picture around it, which grows with the coals
  useLayoutEffect(() => clockRef.current?.parentElement?.style.setProperty('--late', lateBy(deadlineAt)), [deadlineAt, almostOut]);

  if (!deadlineAt) return null;

  return (
    <div
      ref={clockRef}
      data-last={almostOut || undefined}
      data-out={secondsLeft === 0 || undefined}
      className="turn-clock absolute inset-0 z-30 pointer-events-none"
      style={{ width: size, height: size, fontSize: size }}
    >
      <i className="clock-hot" />
      <i className="clock-ember" data-burn="spark" />
      {['right', 'left'].map((part) => (
        <i key={part} className={`clock-${part}`}>
          <i className={`clock-${part}`} data-burn={part}>
            <i className="clock-cord" data-burn={`${part} back`} />
          </i>
        </i>
      ))}
      <i className="clock-spark" data-burn="spark" />
      <span key={almostOut ? secondsLeft : 'calm'} className={almostOut ? 'timer-beat' : ''}>
        {secondsLeft}
      </span>
    </div>
  );
};
