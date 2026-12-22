import { createClientView, type ClientMatchView, type MatchState } from '@kammelhom/engine';
import type { RoomContext, RoomMetaPayload } from './types.js';

/** Everything about a room that is not the card game itself. */
export function buildMeta(ctx: RoomContext, isSpectator = false): RoomMetaPayload {
  const spectators = Array.from(ctx.spectators.values());
  return {
    turnDeadlineAt: ctx.turnDeadlineAt,
    turnTotalSec: ctx.state.settings.turnTimeoutSec,
    afkUntilBySeat: { ...ctx.afkUntilBySeat },
    autoPlaySeats: Array.from(ctx.autoPlaySeats),
    trickReveal: ctx.trickReveal,
    chat: ctx.chat,
    spectators,
    spectatorCount: spectators.length,
    isPrivate: ctx.isPrivate,
    hasPassword: Boolean(ctx.password),
    isSpectator,
    fairness: {
      commitment: ctx.shuffle.commitment,
      seed: ctx.state.phase === 'match_over' ? ctx.shuffle.seed : null,
    },
  };
}

/** What spectators see: only what is on the table. */
export function buildSpectatorView(state: MatchState): ClientMatchView {
  const view = createClientView(state, 0);
  if (view.round) {
    view.round = {
      ...view.round,
      myHand: [],
      // Seat 0's private info must not reach spectators
      declaredProjects: {
        0: view.round.placedProjectSeats.includes(0) ? view.round.declaredProjects[0] : [],
        1: view.round.declaredProjects[1],
        2: view.round.declaredProjects[2],
        3: view.round.declaredProjects[3],
      },
      winningProjects: view.round.winningProjects.filter((p) =>
        view.round!.placedProjectSeats.includes(p.seat)
      ),
      balootHolderSeat:
        view.round.balootDeclaredCount >= 2 ? view.round.balootHolderSeat : null,
      balootDeclaredCount:
        view.round.balootDeclaredCount >= 2 ? view.round.balootDeclaredCount : 0,
      legalCardIds: [],
      allowedBidding: { actions: [], suits: [] },
      canClaimSawaNow: false,
      canDeclareEkkaNow: false,
    };
  }
  return view;
}
