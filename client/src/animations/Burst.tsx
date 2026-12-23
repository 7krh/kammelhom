import React from 'react';

const COLORS = ['#eab43c', '#b5362d', '#f8ebcf'];

/** Diamonds from the rug, thrown outward once from the middle of whatever holds them. */
export const Burst: React.FC<{ count?: number; from: number; to: number; size: number; delayMs?: number }> = ({
  count = 8,
  from,
  to,
  size,
  delayMs = 0,
}) => (
  <div aria-hidden="true" className="burst pointer-events-none absolute left-1/2 top-1/2">
    {Array.from({ length: count }, (_, i) => (
      <span
        key={i}
        style={
          {
            rotate: `${(i * 360) / count}deg`,
            '--from': `${-from}px`,
            '--to': `${-to * (i % 2 ? 0.8 : 1)}px`,
            '--size': `${size * (i % 2 ? 0.7 : 1)}px`,
            '--color': COLORS[i % COLORS.length],
            animationDelay: `${delayMs}ms`,
          } as React.CSSProperties
        }
      />
    ))}
  </div>
);

/** The same diamonds falling once from the top of a window. */
export const DiamondRain: React.FC<{ count?: number; height: number }> = ({ count = 22, height }) => (
  <div aria-hidden="true" className="diamond-rain pointer-events-none absolute inset-x-0 top-0">
    {Array.from({ length: count }, (_, i) => (
      <span
        key={i}
        style={
          {
            left: `${((i * 37) % 100) + 1}%`,
            '--fall': `${height}px`,
            '--spin': `${i % 2 ? 260 : -220}deg`,
            '--size': `${22 + ((i * 7) % 4) * 8}px`,
            '--color': COLORS[i % COLORS.length],
            animationDelay: `${(i * 83) % 700}ms`,
            animationDuration: `${1300 + ((i * 131) % 600)}ms`,
          } as React.CSSProperties
        }
      />
    ))}
  </div>
);
