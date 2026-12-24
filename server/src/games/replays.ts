import { replayOf, type ReplayRound } from '@kammelhom/engine';
import type { RoomContext } from '../rooms/types.js';

/** Keeps each round once it has ended. Call it whenever something at the table changed. */
export function noteRound(ctx: RoomContext): void {
  const { state, replay } = ctx;
  const rounds = state.history.length;
  // A new match began at the same table
  if ((replay.at(-1)?.n ?? 0) > rounds) replay.length = 0;
  if (!state.round?.summary || replay.at(-1)?.n === rounds) return;
  replay.push(replayOf(state)!);
}

/** Every round of a match that is over, with the one that was stopped in the middle. */
export function roundsOf(ctx: RoomContext): ReplayRound[] {
  noteRound(ctx);
  const last = ctx.state.round?.summary ? null : replayOf(ctx.state);
  return last ? [...ctx.replay, last] : ctx.replay;
}
