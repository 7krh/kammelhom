import type { Socket } from 'socket.io';
import {
  acceptPendingSawa,
  cancelQayd,
  challengePendingSawa,
  claimSawa,
  declareProjects,
  dismissQaydVerdict,
  getAllowedBidActions,
  openQayd,
  performDeckCut,
  placeBid,
  placeDoubleAction,
  playCard,
  proceedAfterRound,
  resolveQaydNoCheat,
  startMatch,
  submitQaydClaim,
  submitWrongEkkaQayd,
  teamOf,
  type Seat,
} from '@kammelhom/engine';
import { MatchShuffle } from '../fair/shuffle.js';
import type { Ack, Listen, Parser } from '../net/listen.js';
import {
  nothing,
  parseBid,
  parseClaim,
  parseCutIndex,
  parseDouble,
  parsePlay,
  parseProjects,
  parseQuickQayd,
} from '../net/parse.js';
import type { RoomManager } from './RoomManager.js';
import type { RoomContext } from './types.js';

/** The card game. Only seated players reach these handlers, and the engine decides what is legal. */
export function registerGameHandlers(on: Listen, socket: Socket, rooms: RoomManager): void {
  const { turns } = rooms;

  const seated = <T>(
    event: string,
    parse: Parser<T>,
    run: (at: { ctx: RoomContext; seat: Seat }, payload: T, ack: Ack) => void
  ) =>
    on(event, parse, (payload, ack) => {
      const { ctx, seat } = rooms.requireSeated(socket.id);
      if (!ctx || seat === undefined) return ack({ ok: false, error: 'لست جالساً في هذه الجلسة' });
      run({ ctx, seat }, payload, ack);
    });

  const next = (ctx: RoomContext) => {
    rooms.broadcastAll(ctx);
    turns.scheduleNextAction(ctx);
  };

  /** Ends the current pause (Sawa, Qayd…) and shows everyone the result. */
  const settle = (ctx: RoomContext) => {
    turns.clearAllTimers(ctx);
    ctx.sawaTappedSeats.clear();
    rooms.broadcastResult(ctx);
  };

  seated('game:start', nothing, ({ ctx }) => {
    if (ctx.state.phase !== 'waiting' && ctx.state.phase !== 'match_over') return;
    turns.clearAllTimers(ctx);
    ctx.afkUntilBySeat = {};
    ctx.autoPlaySeats.clear();
    ctx.sawaTappedSeats.clear();
    ctx.trickReveal = null;
    ctx.statsRecorded = false;
    ctx.state.settings.enableDeckCut = false;
    // Each match gets its own secret seed; the previous one has been revealed.
    if (ctx.state.phase === 'match_over') ctx.shuffle = new MatchShuffle();
    startMatch(ctx.state, ctx.shuffle.rng);
    rooms.pushSystemChat(ctx, 'بدأت صكة جديدة — بالتوفيق للجميع');
    rooms.broadcastAll(ctx);
    rooms.broadcastRoomList();
    turns.scheduleNextAction(ctx);
  });

  seated('game:cut', parseCutIndex, ({ ctx, seat }, cutIndex, ack) => {
    const res = performDeckCut(ctx.state, seat, cutIndex);
    ack(res);
    if (res.ok) next(ctx);
  });

  seated('game:bid', parseBid, ({ ctx, seat }, { action, suit }, ack) => {
    const allowed = getAllowedBidActions(ctx.state, seat);
    const legalSuit = action !== 'name_suit' || (suit !== undefined && allowed.suits.includes(suit));
    if (!allowed.actions.includes(action) || !legalSuit) {
      return ack({ ok: false, error: 'خيار غير متاح الآن' });
    }
    const res = placeBid(ctx.state, seat, action, suit, ctx.shuffle.rng);
    ack(res);
    if (res.ok) next(ctx);
  });

  seated('game:double', parseDouble, ({ ctx, seat }, { action, openMode }, ack) => {
    const res = placeDoubleAction(ctx.state, seat, action, openMode);
    ack(res);
    if (res.ok) next(ctx);
  });

  seated('game:declare_projects', parseProjects, ({ ctx, seat }, input, ack) => {
    const res = declareProjects(ctx.state, seat, input);
    ack(res);
    if (res.ok) rooms.broadcastAll(ctx);
  });

  seated('game:play_card', parsePlay, ({ ctx, seat }, { cardId, projects, declareEkka }, ack) => {
    if (ctx.trickReveal) return ack({ ok: false, error: 'انتظر لحظة جمع الأكلة' });
    const { round } = ctx.state;
    if (projects && round?.currentTrickIndex === 0 && round.declaredProjects[seat].length === 0) {
      declareProjects(ctx.state, seat, projects);
    }
    const res = playCard(ctx.state, seat, cardId, { declareEkka, deferLastTrickFinalize: true });
    ack(res);
    if (res.ok) turns.afterCardPlayed(ctx, Boolean(res.trickCompleted), Boolean(res.isLastTrick));
  });

  seated('game:take_trick', nothing, ({ ctx, seat }, _, ack) => {
    // Tap-to-take during Free-mode Sawa reveal (no popup!)
    const pendingSawa = ctx.state.round?.pendingSawa;
    if (ctx.state.phase === 'sawa_pending' && pendingSawa) {
      ctx.sawaTappedSeats.add(seat);
      const waitingFor = turns
        .getConnectedHumanSeats(ctx)
        .filter((s) => teamOf(s) !== teamOf(pendingSawa.seat) && !ctx.sawaTappedSeats.has(s));
      if (waitingFor.length > 0) {
        ack({ ok: true });
        rooms.broadcastMeta(ctx);
        return;
      }
      const res = acceptPendingSawa(ctx.state);
      ack(res);
      if (res.ok) settle(ctx);
      return;
    }

    const reveal = ctx.trickReveal;
    if (!reveal || reveal.sweeping) return ack({ ok: false });
    if (!reveal.tappedSeats.includes(seat)) {
      ctx.trickReveal = { ...reveal, tappedSeats: [...reveal.tappedSeats, seat] };
    }
    const tapped = ctx.trickReveal!.tappedSeats;
    const humans = turns.getConnectedHumanSeats(ctx);
    // Last trick: everyone taps. Other tricks: the winner taps, or anyone if a bot won.
    const ready = reveal.isLastTrick
      ? humans.every((s) => tapped.includes(s))
      : seat === reveal.winnerSeat || !humans.includes(reveal.winnerSeat);
    ack({ ok: true });
    if (ready) turns.triggerTrickSweep(ctx);
    else rooms.broadcastMeta(ctx);
  });

  // --- Sawa ---

  seated('game:sawa', nothing, ({ ctx, seat }, _, ack) => {
    const res = claimSawa(ctx.state, seat);
    ack(res);
    if (!res.ok) return;
    if (res.pending) turns.startSawaChallengeWindow(ctx);
    else settle(ctx);
  });

  seated('game:sawa_accept', nothing, ({ ctx, seat }, _, ack) => {
    const pending = ctx.state.round?.pendingSawa;
    if (!pending) return ack({ ok: false, error: 'لا يوجد طلب سوا معلق' });
    const hasHumanOpponent = turns
      .getConnectedHumanSeats(ctx)
      .some((s) => teamOf(s) !== teamOf(pending.seat));
    if (hasHumanOpponent && teamOf(pending.seat) === teamOf(seat)) {
      return ack({ ok: false, error: 'بانتظار موافقة الفريق الخصم' });
    }
    const res = acceptPendingSawa(ctx.state);
    ack(res);
    if (res.ok) settle(ctx);
  });

  // --- Qayd ---

  seated('game:qayd_open', nothing, ({ ctx, seat }, _, ack) => {
    const res = openQayd(ctx.state, seat);
    ack(res);
    if (!res.ok) return;
    turns.clearAllTimers(ctx);
    ctx.trickReveal = null;
    const deadline = ctx.state.round?.qaydSession?.deadlineAt ?? Date.now() + 35_000;
    ctx.qaydTimer = setTimeout(() => {
      ctx.qaydTimer = null;
      if (ctx.state.phase === 'qayd_review' && ctx.state.round?.qaydSession) {
        resolveQaydNoCheat(ctx.state);
        rooms.broadcastResult(ctx);
      }
    }, Math.max(1000, deadline - Date.now()));
    rooms.broadcastAll(ctx);
  });

  seated('game:qayd_cancel', nothing, ({ ctx, seat }, _, ack) => {
    const res = cancelQayd(ctx.state, seat);
    ack(res);
    if (res.ok) settle(ctx);
  });

  seated('game:qayd_submit', parseClaim, ({ ctx, seat }, claim, ack) => {
    const res = submitQaydClaim(ctx.state, seat, claim);
    ack(res);
    if (res.ok) settle(ctx);
  });

  seated('game:qayd_quick', parseQuickQayd, ({ ctx, seat }, kind, ack) => {
    const res =
      kind === 'wrong_sawa'
        ? challengePendingSawa(ctx.state, seat)
        : submitWrongEkkaQayd(ctx.state, seat);
    ack(res);
    if (!res.ok) return;
    ctx.trickReveal = null;
    settle(ctx);
  });

  seated('game:qayd_dismiss', nothing, ({ ctx }, _, ack) => {
    const res = dismissQaydVerdict(ctx.state);
    ack(res);
    if (res.ok) rooms.broadcastAll(ctx);
  });

  // --- Round flow ---

  seated('game:next_round', nothing, ({ ctx }) => {
    if (ctx.state.phase !== 'round_over') return;
    turns.clearAllTimers(ctx);
    ctx.trickReveal = null;
    const res = proceedAfterRound(ctx.state, ctx.shuffle.rng);
    if (!res.ok) return;
    rooms.broadcastResult(ctx);
    if (!res.matchEnded) turns.scheduleNextAction(ctx);
  });

  seated('game:toggle_auto_play', nothing, ({ ctx, seat }) => {
    if (!ctx.autoPlaySeats.delete(seat)) ctx.autoPlaySeats.add(seat);
    next(ctx);
  });

  seated('game:return_from_afk', nothing, ({ ctx, seat }) => {
    delete ctx.afkUntilBySeat[seat];
    ctx.autoPlaySeats.delete(seat);
    next(ctx);
  });
}
