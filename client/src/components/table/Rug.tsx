import React from 'react';
import { useSettings } from '../../settings';
import '../../styles/motion.css';

/** The Sadu rug: its woven border keeps its shape at every size, around the striped middle. */
export const Rug: React.FC<{ border: number; wide?: boolean; className?: string; style?: React.CSSProperties }> = ({ border, wide, className = '', style }) => (
  <div
    aria-hidden="true"
    data-rug={useSettings().rug}
    data-wide={wide || undefined}
    className={`rug pointer-events-none select-none ${className}`}
    style={{ '--rug-border': `${border}px`, ...style } as React.CSSProperties}
  >
    <div className="rug-field" />
  </div>
);
