import type { AdminGames, StaffOverview } from '@kammelhom/engine';

/** What the API says about the game servers, from their last sign of life. */
export interface Signs { offline?: boolean; seenAt?: number }
/** What came over the line. `live`: it is open now. */
export interface FromLine { live: boolean; lastAt?: number; counts?: StaffOverview; games?: AdminGames }
export interface Live {
  live: boolean;
  /** No game server can be reached. All that does not need one goes on. */
  offline: boolean;
  seenAt?: number;
  /** Only while they are live: old numbers are worse than none. */
  counts?: StaffOverview;
  games?: AdminGames;
}

export function liveOf(line: FromLine, isLost: boolean, signs: Signs = {}): Live {
  if (line.live) return { live: true, offline: false, counts: line.counts, games: line.games };
  const seenAt = Math.max(line.lastAt ?? 0, signs.seenAt ?? 0) || undefined;
  return { live: false, offline: isLost || Boolean(signs.offline), seenAt };
}
