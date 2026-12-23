import type { ClientMatchView, Seat } from '@kammelhom/engine';

/** Whose turn it is, or null when nobody has to do anything. */
export function turnSeatOf({ phase, round }: Pick<ClientMatchView, 'phase' | 'round'>): Seat | null {
  if (!round) return null;
  if (phase === 'doubling') return round.doubleTurnSeat ?? round.turnSeat;
  const waiting = ['playing', 'bidding_r1', 'bidding_hokm_confirm', 'bidding_r2', 'cutting'].includes(phase);
  return waiting ? round.turnSeat : null;
}
