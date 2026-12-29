import React from 'react';
import type { RankId } from '@kammelhom/engine';

export const rankPicture = (rank: RankId | null, small = false) => `assets/look/rank-${rank ?? 'none'}${small ? '-s' : ''}.webp`;

/** Has the large badge ready before it is shown. */
export const loadRankBadge = (rank: RankId | null) => void (new Image().src = rankPicture(rank));

/** A rank's badge: cast metal and cut stone. Without a rank: a setting that still has no stone. `small`: for rows, up to 48 px. */
export const RankBadge: React.FC<{ rank: RankId | null; className?: string; small?: boolean }> = ({
  rank,
  className = 'w-9 h-9',
  small = false,
}) => (
  <span className={`relative block shrink-0 ${className}`} aria-hidden="true">
    {/* The picture is a fifth larger than its place: that part is only the shadow */}
    <img src={rankPicture(rank, small)} alt="" draggable={false} className="absolute -inset-[10%] w-[120%] h-[120%] max-w-none" />
  </span>
);
