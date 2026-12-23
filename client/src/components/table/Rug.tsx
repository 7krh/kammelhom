import React from 'react';

/** The Sadu rug: its woven border keeps its shape at every size, around a calm field the cards stand out on. */
export const Rug: React.FC<{ border: number; className?: string; style?: React.CSSProperties }> = ({ border, className = '', style }) => (
  <div
    aria-hidden="true"
    className={`rug pointer-events-none select-none ${className}`}
    style={{ '--rug-border': `${border}px`, ...style } as React.CSSProperties}
  >
    <div className="rug-field" />
  </div>
);
