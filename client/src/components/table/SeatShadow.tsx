import React from 'react';
import { SEAT_HEIGHT, SEAT_WIDTH } from '../../layout/stageAdapter';

/** What a seat keeps from the lamp: its cards, face and plate as one soft shadow on the rug and the floor, right and down. `dealtMs`: when its cards come. */
export const SeatShadow: React.FC<{ x: number; y: number; scale: number; cards: number; dealtMs?: number }> = ({ x, y, scale, cards, dealtMs }) => {
  const backs = Math.min(cards, 8);
  // As wide as the fan in SeatBadge
  const lean = backs > 1 ? ((backs - 1) / 2) * Math.min(7, 34 / (backs - 1)) : 0;
  return (
    <div
      aria-hidden="true"
      className="seat-shadow pointer-events-none absolute z-[11]"
      style={{ left: x - SEAT_WIDTH / 2, top: y - SEAT_HEIGHT / 2, width: SEAT_WIDTH, height: SEAT_HEIGHT, scale }}
    >
      {backs > 0 && [-lean, 0, lean].map((deg, i) => <i key={i} className={`seat-shadow-card ${dealtMs === undefined ? '' : 'seat-shadow-dealt'}`} style={{ rotate: `${deg}deg`, animationDelay: `${dealtMs ?? 0}ms` }} />)}
      <i className="seat-shadow-face" />
      <i className="seat-shadow-plate" />
    </div>
  );
};
