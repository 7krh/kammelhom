import React from 'react';
import { useSettings } from '../../settings';
import '../../styles/motion.css';

/** The Sadu rug: the two halves of one woven picture (look.css). */
export const Rug: React.FC<{ wide?: boolean; className?: string; style?: React.CSSProperties }> = ({ wide, className = '', style }) => (
  <div
    aria-hidden="true"
    data-rug={useSettings().rug}
    data-wide={wide || undefined}
    className={`rug pointer-events-none select-none ${className}`}
    style={style}
  >
    <i />
    <i />
  </div>
);
