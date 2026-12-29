import React from 'react';

/** Diamonds of leather, felt and linen, thrown outward once from the middle of whatever holds them. */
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
            animationDelay: `${delayMs}ms`,
          } as React.CSSProperties
        }
      />
    ))}
  </div>
);
