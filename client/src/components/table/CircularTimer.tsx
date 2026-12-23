import React, { useEffect, useRef, useState } from 'react';

interface CircularTimerProps {
  deadlineAt: number | null;
  totalSec: number;
  size?: number;
}

export const CircularTimer: React.FC<CircularTimerProps> = ({
  deadlineAt,
  totalSec,
  size = 96,
}) => {
  const ringRef = useRef<SVGCircleElement | null>(null);
  const secondsUntil = () => Math.max(0, Math.ceil(((deadlineAt ?? 0) - Date.now()) / 1000));
  const [secondsLeft, setSecondsLeft] = useState(secondsUntil);

  const stroke = Math.max(4, Math.round(size * 0.08));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  // The number re-renders once a second; the browser runs the ring by itself.
  useEffect(() => {
    if (!deadlineAt) return;
    setSecondsLeft(secondsUntil());
    const id = window.setInterval(() => setSecondsLeft(secondsUntil()), 120);
    return () => window.clearInterval(id);
  }, [deadlineAt]);

  useEffect(() => {
    if (!deadlineAt) return;
    const left = Math.max(0, deadlineAt - Date.now());
    const progress = Math.min(1, left / Math.max(1000, totalSec * 1000));
    const anim = ringRef.current?.animate(
      [{ strokeDashoffset: circumference * (1 - progress) }, { strokeDashoffset: circumference }],
      { duration: left, easing: `steps(${Math.max(1, Math.ceil(left / 100))})`, fill: 'forwards' }
    );
    return () => anim?.cancel();
  }, [deadlineAt, totalSec, circumference]);

  if (!deadlineAt) return null;

  const almostOut = secondsLeft <= 4;

  return (
    <div
      className="absolute inset-0 flex items-center justify-center rounded-full bg-[var(--night-800)]/95 z-30 pointer-events-none"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90 absolute inset-0">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth={stroke}
        />
        <circle
          ref={ringRef}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={almostOut ? '#fff1c9' : '#eab43c'}
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeLinecap="round"
        />
      </svg>
      <span
        key={almostOut ? secondsLeft : 'calm'}
        className={`font-bold leading-none ${almostOut ? 'animate-pop-in text-[#ffd56b]' : 'text-white'}`}
        style={{ fontSize: `${Math.round(size * (almostOut ? 0.48 : 0.4))}px` }}
      >
        {secondsLeft}
      </span>
    </div>
  );
};
