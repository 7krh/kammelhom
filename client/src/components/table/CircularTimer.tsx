import React, { useEffect, useState } from 'react';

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
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!deadlineAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [deadlineAt]);

  const remainingMs = Math.max(0, (deadlineAt ?? 0) - now);
  const secondsLeft = Math.ceil(remainingMs / 1000);

  if (!deadlineAt) return null;

  const progress = Math.min(1, remainingMs / Math.max(1000, totalSec * 1000));

  const stroke = Math.max(4, Math.round(size * 0.08));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const ringColor =
    secondsLeft <= 4 ? '#ef4444' : secondsLeft <= 8 ? '#facc15' : '#eab308';

  return (
    <div
      className="absolute inset-0 flex items-center justify-center rounded-full bg-black/75 z-30 pointer-events-none"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90 absolute inset-0">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
        />
      </svg>
      <span
        className="text-white font-black leading-none drop-shadow"
        style={{ fontSize: `${Math.round(size * 0.38)}px` }}
      >
        {secondsLeft}
      </span>
    </div>
  );
};
