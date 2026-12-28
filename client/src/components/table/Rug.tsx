import React from 'react';
import { useSettings } from '../../settings';
import '../../styles/motion.css';

/** The Sadu rug: one woven picture whose bands repeat (look.css). */
export const Rug: React.FC<{ wide?: boolean; className?: string; style?: React.CSSProperties }> = ({ wide, className = '', style }) => (
  <div
    aria-hidden="true"
    data-rug={useSettings().rug}
    data-wide={wide || undefined}
    className={`rug pointer-events-none select-none ${className}`}
    style={style}
  />
);
