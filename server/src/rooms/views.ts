import { createClientView, type ClientMatchView, type MatchState, type Seat } from '@kammelhom/engine';
import { hostSeatOf } from './seats.js';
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
    contest: ctx.contest ?? undefined,
    hostSeat: hostSeatOf(ctx),
    quick: ctx.quick !== null,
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

/**
 * What a bot may use to decide for `seat`: the match without cards that seat has not seen. A substitute
 * must not play better than a person could, not even through a later change to the bot.
 */
export function buildBotView(state: MatchState, seat: Seat): MatchState {
  const { round } = state;
  // In these phases everyone sees all hands
  const isOpen = state.phase === 'sawa_pending' || state.phase === 'qayd_review' || state.phase === 'qayd_verdict';
  if (!round || isOpen) return state;
  const only = <T>(bySeat: Record<Seat, T[]>): Record<Seat, T[]> => ({ 0: [], 1: [], 2: [], 3: [], [seat]: bySeat[seat] });
  const plays = [...round.completedTricks.flatMap((t) => t.plays), ...round.currentTrick];
  const seen = new Set([...plays.map((p) => p.card), ...round.hands[seat]].map((c) => c.id));
  const isPublic = (s: Seat) => s === seat || round.placedProjectSeats.includes(s);
  return {
    ...state,
    round: {
      ...round,
      hands: only(round.hands),
      initialHands: only(round.initialHands),
      availableProjects: only(round.availableProjects),
      declaredProjects: {
        0: isPublic(0) ? round.declaredProjects[0] : [],
        1: isPublic(1) ? round.declaredProjects[1] : [],
        2: isPublic(2) ? round.declaredProjects[2] : [],
        3: isPublic(3) ? round.declaredProjects[3] : [],
      },
      winningProjects: round.winningProjects.filter((p) => isPublic(p.seat)),
      balootHolderSeat:
        round.balootHolderSeat === seat || round.balootDeclaredCount >= 2 ? round.balootHolderSeat : null,
      deckRemaining: [],
      // A wrong play is known once a card that proves it was seen
      violations: round.violations
        .map((v) => ({ ...v, requiredCards: v.requiredCards.filter((c) => seen.has(c.id)) }))
        .filter((v) => v.requiredCards.length > 0),
    },
  };
}
