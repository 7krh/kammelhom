import React from 'react';
import type { RankId } from '@kammelhom/engine';
import { Burst } from '../../animations/Burst';
import { RankBadge } from './RankBadge';

export type RankWay = 'up' | 'down' | 'first';

/** The badge leaves the ground this long before its sound, and hits it on the sound's last note (`first`: on the big chord). */
export const RANK_TURN: Record<RankWay, { lead: number; hit: number }> = {
  up: { lead: 380, hit: 270 },
  down: { lead: 200, hit: 320 },
  first: { lead: 0, hit: 660 },
};

const FILL = 'block w-full h-full';

/** One side of the metal: its face, and the thickness below it. */
const Side: React.FC<{ rank: RankId | null; side: 'old' | 'new' }> = ({ rank, side }) => (
  <>
    {[3, 2, 1, 0].map((below) => (
      <b key={below} data-side={side} data-edge={below > 0 || undefined} style={{ '--below': below } as React.CSSProperties}>
        <RankBadge rank={rank} className={FILL} />
      </b>
    ))}
  </>
);

/**
 * The badge changes: up it is tossed like a coin and lands as the new one, down it falls over on to its other side,
 * and the first one of a season drops on its empty place. `late` starts it that many ms into the way.
 */
export const RankTurn: React.FC<{ from: RankId | null; to: RankId | null; way: RankWay; place: number; large: boolean; late: number; className: string }> = ({
  from,
  to,
  way,
  place,
  large,
  late,
  className,
}) => {
  const { lead, hit } = RANK_TURN[way];
  const flight = lead + hit;
  /** About as large as the badge. */
  const px = way === 'first' && large ? 220 : large ? 128 : 80;
  return (
    <div
      className={`rank-turn ${className}`}
      data-way={way}
      data-large={large || undefined}
      style={{ '--flight': `${flight}ms`, '--late': `${-late}ms`, '--hit': `${flight - late}ms` } as React.CSSProperties}
    >
      {way !== 'down' && <i className="rank-glow" aria-hidden="true" />}
      <i className="rank-puff" aria-hidden="true" />
      {way !== 'down' && (
        <Burst count={8 + place} from={px * 0.4} to={px * (way === 'first' ? 1.05 : 1.4)} size={px * (way === 'first' ? 0.13 : 0.2)} delayMs={flight - late} />
      )}
      {way === 'first' && (
        <span className="rank-empty">
          <RankBadge rank={null} className={FILL} />
        </span>
      )}
      <i className="rank-shade" aria-hidden="true" />
      <div className="rank-fly">
        {way === 'first' ? (
          <RankBadge rank={to} className={FILL} />
        ) : (
          <div className="rank-spin">
            <Side rank={from} side="old" />
            <Side rank={to} side="new" />
          </div>
        )}
        {way === 'down' ? (
          <span className="rank-dark"><RankBadge rank={to} className={FILL} /></span>
        ) : (
          <span className="rank-glint"><span><RankBadge rank={to} className={FILL} /></span></span>
        )}
      </div>
    </div>
  );
};
