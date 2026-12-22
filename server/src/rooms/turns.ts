import {
  acceptPendingSawa,
  challengePendingSawa,
  chooseBotAction,
  claimSawa,
  declareProjects,
  finalizePendingLastTrick,
  getAllowedBidActions,
  openQayd,
  performDeckCut,
  placeBid,
  placeDoubleAction,
  playCard,
  submitQaydClaim,
  submitWrongEkkaQayd,
  teamOf,
  type BidActionType,
  type Seat,
} from '@kammelhom/engine';
import type { RoomContext } from './types.js';

/** What the turn clock needs from the room it runs in. */
export interface RoomOutput {
  broadcastAll(ctx: RoomContext): void;
  broadcastMeta(ctx: RoomContext): void;
  broadcastRoomList(): void;
  recordStatsIfMatchOver(ctx: RoomContext): void;
}

/** Runs the clock of a table: turn timers, bot moves, collecting tricks and the Sawa window. */
export class RoomTurns {
  constructor(private room: RoomOutput) {}

  private clearTurnTimers(ctx: RoomContext): void {
    if (ctx.botTimer) clearTimeout(ctx.botTimer);
    if (ctx.turnTimer) clearTimeout(ctx.turnTimer);
    ctx.botTimer = null;
    ctx.turnTimer = null;
    ctx.turnDeadlineAt = null;
  }

  clearAllTimers(ctx: RoomContext): void {
    this.clearTurnTimers(ctx);
    if (ctx.trickRevealTimer) {
      clearTimeout(ctx.trickRevealTimer);
      ctx.trickRevealTimer = null;
    }
    if (ctx.qaydTimer) {
      clearTimeout(ctx.qaydTimer);
      ctx.qaydTimer = null;
    }
    if (ctx.sawaTimer) {
      clearTimeout(ctx.sawaTimer);
      ctx.sawaTimer = null;
    }
  }

  getConnectedHumanSeats(ctx: RoomContext): Seat[] {
    const seats: Seat[] = [];
    for (const s of [0, 1, 2, 3] as Seat[]) {
      const p = ctx.state.players[s];
      if (!p.isBot && p.connected && !ctx.afkUntilBySeat[s] && !ctx.autoPlaySeats.has(s)) {
        seats.push(s);
      }
    }
    return seats;
  }

  startSawaChallengeWindow(ctx: RoomContext): void {
    this.clearAllTimers(ctx);
    ctx.sawaTappedSeats.clear();
    const pending = ctx.state.round?.pendingSawa;
    if (!pending) return;

    this.room.broadcastAll(ctx);

    const oppSeats = ([0, 1, 2, 3] as Seat[]).filter(
      (s) => teamOf(s) !== teamOf(pending.seat)
    );
    const botOpponents = oppSeats.filter((s) => ctx.state.players[s].isBot);
    const hasHumanOpponent = oppSeats.some(
      (s) => !ctx.state.players[s].isBot && ctx.state.players[s].connected
    );

    if (botOpponents.length > 0) {
      const botSeat = botOpponents[0];
      const botDec = chooseBotAction(ctx.state, botSeat);
      if (botDec.kind === 'qayd_sawa') {
        // Bot spots invalid Sawa after a natural 1.6s pause and challenges!
        ctx.sawaTimer = setTimeout(() => {
          ctx.sawaTimer = null;
          if (ctx.state.phase === 'sawa_pending') {
            challengePendingSawa(ctx.state, botSeat);
            this.room.recordStatsIfMatchOver(ctx);
            this.room.broadcastAll(ctx);
            this.room.broadcastRoomList();
          }
        }, 1600);
        return;
      }
      if (!hasHumanOpponent) {
        // Valid Sawa against bots -> reveal for 2.6s (or tap immediately to take!)
        ctx.sawaTimer = setTimeout(() => {
          ctx.sawaTimer = null;
          if (ctx.state.phase === 'sawa_pending') {
            acceptPendingSawa(ctx.state);
            this.room.recordStatsIfMatchOver(ctx);
            this.room.broadcastAll(ctx);
            this.room.broadcastRoomList();
          }
        }, 2600);
        return;
      }
    }

    // Human opponent window: 5s reveal (no popup — tap table to accept or press `قيدها → سوا خطأ`)
    const remainingMs = Math.max(1500, pending.deadlineAt - Date.now());
    ctx.sawaTimer = setTimeout(() => {
      ctx.sawaTimer = null;
      if (ctx.state.phase === 'sawa_pending') {
        acceptPendingSawa(ctx.state);
        this.room.recordStatsIfMatchOver(ctx);
        this.room.broadcastAll(ctx);
        this.room.broadcastRoomList();
      }
    }, remainingMs);
  }

  triggerTrickSweep(ctx: RoomContext): void {
    if (!ctx.trickReveal || ctx.trickReveal.sweeping) return;
    if (ctx.trickRevealTimer) {
      clearTimeout(ctx.trickRevealTimer);
      ctx.trickRevealTimer = null;
    }
    const wasLastTrick = ctx.trickReveal.isLastTrick;
    ctx.trickReveal = { ...ctx.trickReveal, sweeping: true };
    this.room.broadcastMeta(ctx);

    ctx.trickRevealTimer = setTimeout(() => {
      ctx.trickRevealTimer = null;
      ctx.trickReveal = null;
      if (wasLastTrick && ctx.state.round?.awaitingLastTrickFinalize) {
        finalizePendingLastTrick(ctx.state);
      }
      this.room.recordStatsIfMatchOver(ctx);
      this.room.broadcastAll(ctx);
      this.room.broadcastRoomList();
      if (!wasLastTrick) {
        this.scheduleNextAction(ctx, 420);
      }
    }, 380);
  }

  afterCardPlayed(
    ctx: RoomContext,
    trickCompleted: boolean,
    isLastTrick = false
  ): void {
    this.clearAllTimers(ctx);
    const round = ctx.state.round;

    if (trickCompleted && round?.lastCompletedTrick) {
      const winnerSeat = round.lastCompletedTrick.winnerSeat;
      const lastTrick = isLastTrick || Boolean(round.awaitingLastTrickFinalize);
      const winnerIsHuman =
        !ctx.state.players[winnerSeat].isBot &&
        ctx.state.players[winnerSeat].connected &&
        !ctx.autoPlaySeats.has(winnerSeat) &&
        !ctx.afkUntilBySeat[winnerSeat];

      // Tap-to-take hold timings:
      // - Last trick (Trick 8): 5s hold (or advances immediately when all connected humans tap!)
      // - Normal tricks (1..7): 3s hold for human winner to tap (auto-sweeps at 3s); 1.15s if bot won!
      const holdMs = lastTrick ? 5000 : winnerIsHuman ? 3000 : 1150;
      ctx.trickReveal = {
        plays: [...round.lastCompletedTrick.plays],
        winnerSeat,
        trickIndex: round.lastCompletedTrick.index,
        sweeping: false,
        isLastTrick: lastTrick,
        tapDeadlineAt: Date.now() + holdMs,
        tappedSeats: [],
      };
      this.room.broadcastAll(ctx);

      ctx.trickRevealTimer = setTimeout(() => {
        ctx.trickRevealTimer = null;
        this.triggerTrickSweep(ctx);
      }, holdMs);
    } else {
      this.room.recordStatsIfMatchOver(ctx);
      this.room.broadcastAll(ctx);
      this.scheduleNextAction(ctx);
    }
  }

  /**
   * Defensive fallback when a bot's chosen auction action is rejected or missing.
   * Only uses actions returned by the engine for the current authoritative state.
   */
  private applyFallbackBotBid(ctx: RoomContext, seat: Seat): boolean {
    const allowed = getAllowedBidActions(ctx.state, seat);
    if (allowed.actions.length === 0) return false;
    const fallback: BidActionType | undefined = allowed.actions.includes('pass')
      ? 'pass'
      : allowed.actions.includes('wala')
        ? 'wala'
        : allowed.actions.includes('confirm_hokm')
          ? 'confirm_hokm'
          : allowed.actions.includes('name_suit')
            ? 'name_suit'
            : allowed.actions[0];
    if (!fallback) return false;
    const suit = fallback === 'name_suit' ? allowed.suits[0] : undefined;
    if (fallback === 'name_suit' && !suit) return false;
    return placeBid(ctx.state, seat, fallback, suit, ctx.shuffle.rng).ok;
  }

  private executeBotDecision(
    ctx: RoomContext,
    seat: Seat
  ): { trickCompleted: boolean; isLastTrick: boolean } {
    const { state } = ctx;
    const decision = chooseBotAction(state, seat);

    if (decision.kind === 'cut') {
      performDeckCut(state, seat, decision.cutIndex);
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'bid') {
      const res = placeBid(state, seat, decision.action, decision.suit, ctx.shuffle.rng);
      if (!res.ok) {
        if (!this.applyFallbackBotBid(ctx, seat)) {
          console.warn('[bot] rejected bid and no fallback was available', {
            seat,
            action: decision.action,
            error: res.error,
          });
        }
      }
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'double') {
      const res = placeDoubleAction(state, seat, decision.action, decision.openMode);
      if (!res.ok && !this.applyFallbackBotBid(ctx, seat)) {
        console.warn('[bot] rejected double and no fallback was available', {
          seat,
          action: decision.action,
          error: res.error,
        });
      }
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'declare_projects') {
      declareProjects(state, seat);
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'sawa') {
      const res = claimSawa(state, seat);
      if (res.ok && res.pending) {
        this.startSawaChallengeWindow(ctx);
      }
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'qayd') {
      if (openQayd(state, seat).ok) {
        submitQaydClaim(state, seat, decision.claim);
      }
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'qayd_ekka') {
      submitWrongEkkaQayd(state, seat);
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'qayd_sawa') {
      challengePendingSawa(state, seat);
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'accept_sawa') {
      acceptPendingSawa(state);
      return { trickCompleted: false, isLastTrick: false };
    }
    if (decision.kind === 'play') {
      const res = playCard(state, seat, decision.cardId, {
        declareEkka: decision.declareEkka,
        deferLastTrickFinalize: true,
      });
      return {
        trickCompleted: Boolean(res.trickCompleted),
        isLastTrick: Boolean(res.isLastTrick),
      };
    }
    if (decision.kind === 'none') {
      // Only auction phases have a generic legal fallback; in play a missing decision remains a no-op.
      this.applyFallbackBotBid(ctx, seat);
    }
    return { trickCompleted: false, isLastTrick: false };
  }

  scheduleNextAction(ctx: RoomContext, botDelayMs?: number): void {
    const { state } = ctx;
    const round = state.round;
    if (!round) return;
    if (
      state.phase === 'waiting' ||
      state.phase === 'sawa_pending' ||
      state.phase === 'qayd_review' ||
      state.phase === 'qayd_verdict' ||
      state.phase === 'round_over' ||
      state.phase === 'match_over' ||
      round.awaitingLastTrickFinalize ||
      Boolean(ctx.trickReveal)
    ) {
      // Paused: the Sawa, Qayd or trick timer that ends the pause must keep running.
      this.clearTurnTimers(ctx);
      this.room.broadcastMeta(ctx);
      return;
    }
    this.clearAllTimers(ctx);

    const activeSeat =
      state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
    if (activeSeat === null) return;

    const activePlayer = state.players[activeSeat];
    const isBotControlled =
      activePlayer.isBot ||
      !activePlayer.connected ||
      ctx.autoPlaySeats.has(activeSeat) ||
      Boolean(ctx.afkUntilBySeat[activeSeat]);

    if (isBotControlled) {
      ctx.turnDeadlineAt = null;
      this.room.broadcastMeta(ctx);

      let effectiveDelay = botDelayMs;
      if (effectiveDelay === undefined) {
        if (round.biddingPhase === 'r1_fresh' && round.bids.length === 0) {
          // deal animation and the dealer's call first; the match opens behind a 1550 ms VS screen
          effectiveDelay = 2700 + (round.dealNumber === 1 ? 1130 : 0);
        } else if (round.biddingPhase === 'qablak') {
          effectiveDelay = 750;
        } else if (round.biddingPhase === 'hokm_confirm' || round.biddingPhase === 'hokm2_suit') {
          effectiveDelay = 850;
        } else if (round.biddingPhase === 'r2_fresh' && round.r2FreshCount === 0) {
          effectiveDelay = 1350;
        } else if (state.phase === 'bidding_r1' || state.phase === 'bidding_r2') {
          effectiveDelay = 980 + Math.floor(Math.random() * 240);
        } else if (state.phase === 'doubling') {
          effectiveDelay = 1100;
        } else if (state.phase === 'playing' && round.currentTrickIndex === 0 && round.currentTrick.length === 0) {
          effectiveDelay = 1700;
        } else if (state.phase === 'playing' && round.currentTrickIndex === 0) {
          effectiveDelay = 980;
        } else {
          effectiveDelay = 820 + Math.floor(Math.random() * 180);
        }
      }

      ctx.botTimer = setTimeout(() => {
        ctx.botTimer = null;
        const wasPlaying = state.phase === 'playing';
        const { trickCompleted, isLastTrick } = this.executeBotDecision(ctx, activeSeat);
        if (wasPlaying && trickCompleted) {
          this.afterCardPlayed(ctx, true, isLastTrick);
        } else {
          this.room.recordStatsIfMatchOver(ctx);
          this.room.broadcastAll(ctx);
          this.scheduleNextAction(ctx);
        }
      }, effectiveDelay);
      return;
    }

    // Unlimited timer (`turnTimeoutSec === 0`): no countdown and no AFK auto-kick
    if (state.settings.turnTimeoutSec === 0) {
      ctx.turnDeadlineAt = null;
      this.room.broadcastMeta(ctx);
      return;
    }

    // Limited turn timer
    const timeoutSec = state.settings.turnTimeoutSec || 15;
    ctx.turnDeadlineAt = Date.now() + timeoutSec * 1000;
    this.room.broadcastMeta(ctx);

    ctx.turnTimer = setTimeout(() => {
      ctx.turnTimer = null;
      ctx.afkUntilBySeat[activeSeat] = Date.now() + 60_000;
      const wasPlaying = state.phase === 'playing';
      const { trickCompleted, isLastTrick } = this.executeBotDecision(ctx, activeSeat);
      if (wasPlaying && trickCompleted) {
        this.afterCardPlayed(ctx, true, isLastTrick);
      } else {
        this.room.recordStatsIfMatchOver(ctx);
        this.room.broadcastAll(ctx);
        this.scheduleNextAction(ctx, 680);
      }
    }, timeoutSec * 1000);
  }
}
