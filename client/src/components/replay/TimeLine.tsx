import React from 'react';
import { t } from '../../i18n';

interface TimeLineProps {
  min: number;
  max: number;
  value: number;
  onMove: (to: number) => void;
  /** Marks on it. */
  children?: React.ReactNode;
}

/** The match on a loom: what was played is woven, what comes is still bare thread, and the shuttle lies between them. */
export const TimeLine: React.FC<TimeLineProps> = ({ min, max, value, onMove, children }) => (
  <div className="rp-line" style={{ '--at': max > min ? (value - min) / (max - min) : 0 } as React.CSSProperties}>
    <input type="range" className="rp-bar" aria-label={t('وين وصلت في الجولة')} min={min} max={max} value={value} onChange={(e) => onMove(Number(e.target.value))} />
    <div className="rp-loom" aria-hidden="true"><div><div /></div></div>
    <div className="rp-shuttle" aria-hidden="true" />
    {children}
  </div>
);
