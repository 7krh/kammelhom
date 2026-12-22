import { SEATS } from './seats.js';
import type { RoomContext } from './types.js';
import type { Seat } from '@kammelhom/engine';

/** What is different at a table whose match counts for something: ranked play or a league of friends. */
export const CONTEST = {
  /** Away this long in a row, or this long in one match, counts as having left. */
  awayMs: 120_000,
  awayTotalMs: 240_000,
  /** Three or more connections lost within `outageMs`, and not back after `outageWaitMs`: our fault. */
  outageMs: 10_000,
  outageWaitMs: 15_000,
  /** Ranked goes on by itself after a round. */
  roundPauseMs: 8000,
  /** For the first decision, while the players' screens still open the table. */
  firstTurnMs: 20_000,
};

/** Before a friendly match: a phone drops the connection when its owner sends the code to friends. */
export const WAITING_ROOM = {
  /** How long a player without a connection keeps their seat and the host role. */
  keepSeatMs: 120_000,
};

/** A player who is disconnected or lets turns run out. */
export interface Away {
  /** Null while the player is here. */
  since: number | null;
  /** When the connection was lost, if that is the reason. */
  droppedAt: number | null;
  /** All earlier absences in this match together. */
  totalMs: number;
}

export const isRanked = (ctx: RoomContext): boolean => ctx.contest?.kind === 'ranked';
export const isRankedRoom = (roomId: string): boolean => roomId.startsWith('RANKED-');
/** Only the server opens these tables. */
export const isReservedRoom = (roomId: string): boolean => isRankedRoom(roomId) || isQuickRoom(roomId);
export const isQuickRoom = (roomId: string): boolean => roomId.startsWith('QUICK-');
export const isPlaying = ({ state }: RoomContext): boolean => state.phase !== 'waiting' && state.phase !== 'match_over';

/** The match is over, but its result is not in the database yet. */
export const owesResult = (ctx: RoomContext): boolean =>
  ctx.contest !== null && ctx.state.phase === 'match_over' && !ctx.contestRecorded;

/** A ranked match is played to the end even when nobody is there. */
export const mustStay = (ctx: RoomContext): boolean => owesResult(ctx) || (isRanked(ctx) && isPlaying(ctx));

const awayOf = (ctx: RoomContext, seat: Seat): Away =>
  (ctx.away[seat] ??= { since: null, droppedAt: null, totalMs: 0 });

export function dropped(ctx: RoomContext, seat: Seat, now = Date.now()): void {
  const away = awayOf(ctx, seat);
  away.since ??= now;
  away.droppedAt ??= now;
}

/** The absence began when the turn did, so missing many turns adds up even for someone who is connected. */
export function missedTurn(ctx: RoomContext, seat: Seat, now = Date.now()): void {
  awayOf(ctx, seat).since ??= now - ctx.state.settings.turnTimeoutSec * 1000;
}

export function cameBack(ctx: RoomContext, seat: Seat, now = Date.now()): void {
  const away = awayOf(ctx, seat);
  if (away.since !== null) away.totalMs += now - away.since;
  away.since = away.droppedAt = null;
  delete ctx.afkUntilBySeat[seat];
}

/** The table moved to another server. That absence is not the players' fault. */
export function forgiveAbsence(ctx: RoomContext): void {
  for (const seat of SEATS) Object.assign(awayOf(ctx, seat), { since: null, droppedAt: null });
}

const isHeld = (ctx: RoomContext, seat: Seat) => !ctx.state.players[seat].isBot;

/** Seats whose player stayed away too long. */
export const goneTooLong = (ctx: RoomContext, now = Date.now()): Seat[] =>
  SEATS.filter((seat) => {
    const { since, totalMs } = awayOf(ctx, seat);
    if (!isHeld(ctx, seat) || since === null) return false;
    return now - since >= CONTEST.awayMs || totalMs + now - since >= CONTEST.awayTotalMs;
  });

/** Before the match: seats whose player did not come back in time. */
export const seatsToFree = (ctx: RoomContext, now = Date.now()): Seat[] =>
  SEATS.filter((seat) => {
    const since = ctx.away[seat]?.since ?? null;
    return isHeld(ctx, seat) && since !== null && now - since >= WAITING_ROOM.keepSeatMs;
  });

/** Most of the table vanished at once and stayed away. */
export function isOutage(ctx: RoomContext, now = Date.now()): boolean {
  const drops = SEATS.filter((s) => isHeld(ctx, s))
    .map((s) => awayOf(ctx, s).droppedAt)
    .filter((at): at is number => at !== null)
    .sort((a, b) => a - b);
  // Of four sorted times, three neighbours are close if any three are
  return drops.some((first, i) => {
    const third = drops[i + 2];
    return third !== undefined && third - first <= CONTEST.outageMs && now - third >= CONTEST.outageWaitMs;
  });
}

export function noCardPlayed({ state }: RoomContext): boolean {
  const { history, round } = state;
  return history.length === 0 && !round?.currentTrick.length && !round?.completedTricks.length;
}
