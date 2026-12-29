import React from 'react';
import { useSettings } from '../../settings';
import '../../styles/motion.css';

/** The Sadu rug. The second half is only used where the picture is put together from two parts (look.css). */
export const Rug: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className = '', style }) => (
  <div
    aria-hidden="true"
    data-rug={useSettings().rug}
    className={`rug pointer-events-none select-none ${className}`}
    style={style}
  >
    <i />
    <i />
  </div>
);
