import React from 'react';
import { t } from '../../i18n';

interface TimeLineProps {
  min: number;
  max: number;
  value: number;
  onMove: (to: number) => void;
  /** While it plays: how long this step lasts. The shuttle glides to the next one instead of hopping. */
  glide?: number;
  /** Marks on it. */
  children?: React.ReactNode;
}

/** The match on a loom: what was played is woven, what comes is still bare thread, and the shuttle lies between them. */
export const TimeLine: React.FC<TimeLineProps> = ({ min, max, value, onMove, glide = 0, children }) => (
  <div
    className="rp-line"
    data-glide={glide > 0 || undefined}
    style={{ '--at': max > min ? (Math.min(max, glide > 0 ? value + 1 : value) - min) / (max - min) : 0, '--glide': `${glide}ms` } as React.CSSProperties}
  >
    <input type="range" className="rp-bar" aria-label={t('وين وصلت في الجولة')} min={min} max={max} value={value} onChange={(e) => onMove(Number(e.target.value))} />
    <div key={`loom${min}`} className="rp-loom" aria-hidden="true"><div><div /></div></div>
    <div key={`shuttle${min}`} className="rp-shuttle" aria-hidden="true" />
    {children}
  </div>
);
