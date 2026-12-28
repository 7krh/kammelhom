import { createCard, createMatchState, placeBid, startMatch, type Phase, type Seat } from '@kammelhom/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatchShuffle } from '../src/fair/shuffle.js';
import { makeBot, mindAt } from '../src/rooms/seats.js';
import { RoomTurns } from '../src/rooms/turns.js';
import type { RoomContext } from '../src/rooms/types.js';

describe('turn clock', () => {
  afterEach(() => vi.useRealTimers());

  // Someone joining or leaving re-plans the next move; the pause must still end by itself.
  it.each<[Phase, 'sawaTimer' | 'qaydTimer' | 'trickRevealTimer']>([
    ['kasho', 'sawaTimer'],
    ['sawa_pending', 'sawaTimer'],
    ['qayd_review', 'qaydTimer'],
    ['playing', 'trickRevealTimer'],
  ])('keeps the timer that ends a pause in %s', (phase, timer) => {
    vi.useFakeTimers();
    const state = createMatchState('T', { 0: makeBot(0), 1: makeBot(1), 2: makeBot(2), 3: makeBot(3) });
    startMatch(state);
    state.phase = phase;
    const ended = vi.fn();
    const ctx = {
      state,
      trickReveal: timer === 'trickRevealTimer' ? {} : null,
      [timer]: setTimeout(ended, 1000),
      decision: {},
    } as unknown as RoomContext;
    const out = { broadcastAll: vi.fn(), broadcastMeta: vi.fn(), broadcastRoomList: vi.fn(), recordStatsIfMatchOver: vi.fn(), broadcastResult: vi.fn(), closeBroken: vi.fn() };

    new RoomTurns(out).scheduleNextAction(ctx);
    vi.advanceTimersByTime(1000);
    expect(ended).toHaveBeenCalledOnce();
  });

  const table = () => {
    vi.useFakeTimers();
    const state = createMatchState('T', { 0: makeBot(0), 1: makeBot(1), 2: makeBot(2), 3: makeBot(3) });
    startMatch(state);
    const ctx = {
      state, shuffle: new MatchShuffle(), trickReveal: null, decision: {}, afkUntilBySeat: {}, autoPlaySeats: new Set(), sawaTappedSeats: new Set(), strength: {},
    } as unknown as RoomContext;
    const out = { broadcastAll: vi.fn(), broadcastMeta: vi.fn(), broadcastRoomList: vi.fn(), recordStatsIfMatchOver: vi.fn(), broadcastResult: vi.fn(), closeBroken: vi.fn() };
    return { ctx, state, out, round: state.round!, turns: new RoomTurns(out) };
  };

  it('shows the cards of a كاشو once, whoever joins or leaves meanwhile, and deals again', () => {
    const { ctx, state, round, out, turns } = table();
    const by = round.turnSeat;
    round.hands[by] = (['7', '8', '9'] as const).flatMap((r) => [createCard('spades', r), createCard('hearts', r)]).slice(0, 5);
    turns.scheduleNextAction(ctx);
    vi.advanceTimersByTime(4000); // the computer calls it by itself
    expect(state).toMatchObject({ phase: 'kasho', round: { kashoSeat: by } });
    vi.advanceTimersByTime(2000);
    turns.resume(ctx);
    turns.clearAllTimers(ctx); // the table moves to another server
    turns.restore(ctx, 0);
    expect(state.phase).toBe('kasho');
    out.broadcastAll.mockClear();
    vi.advanceTimersByTime(3000);
    expect(state).toMatchObject({ phase: 'bidding_r1', round: { dealNumber: 2, dealerSeat: 0, kashoSeat: null, bids: [] } });
    expect(out.broadcastAll).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(3500);
    expect(state.round!.bids.length + Number(state.phase === 'kasho')).toBeGreaterThan(0); // and it goes on
  });

  it('calls كاشو for a person by itself when an opponent bought, without counting them as away', () => {
    for (const ranked of [false, true]) {
      const { ctx, state, round, turns } = table();
      const [buyer, me] = [round.turnSeat, ((round.turnSeat + 1) % 4) as Seat];
      if (ranked) ctx.contest = { kind: 'ranked' } as never;
      Object.assign(state.players[me], { id: 'x', isBot: false, connected: true });
      state.settings.turnTimeoutSec = 15;
      round.hands[me] = (['7', '8', '9'] as const).flatMap((r) => [createCard('spades', r), createCard('hearts', r)]).slice(0, 5);
      placeBid(state, buyer, 'sun');
      turns.scheduleNextAction(ctx);
      expect(state.phase).toBe('bidding_r1'); // everyone hears the صن first
      vi.advanceTimersByTime(1500);
      expect(state).toMatchObject({ phase: 'kasho', round: { kashoSeat: me } });
      expect(ctx.afkUntilBySeat[me]).toBeUndefined();
      vi.useRealTimers();
    }
  });

  it('closes only the broken table when a timed move fails', () => {
    const { ctx, out, turns } = table();
    turns.scheduleNextAction(ctx);
    ctx.state.round!.hands = null as never;
    vi.advanceTimersByTime(5000);
    expect(out.closeBroken).toHaveBeenCalledOnce();
  });

  it('does not restart the clock when someone joins, leaves or toggles auto-play', () => {
    const { ctx, state, round, turns } = table();
    state.settings.turnTimeoutSec = 10;
    state.players[round.turnSeat!].isBot = false;
    const late = round.turnSeat!;
    turns.scheduleNextAction(ctx);
    for (let i = 0; i < 12; i++) {
      vi.advanceTimersByTime(900);
      if (!ctx.afkUntilBySeat[late]) turns.resume(ctx);
    }
    expect(ctx.afkUntilBySeat[late]).toBeDefined();
  });

  it('moves for an absent player about as well as they would, but the same for everyone in a league', () => {
    const { ctx, state } = table();
    Object.assign(state.players[1], { id: 'x', isBot: false, connected: false });
    expect(mindAt(ctx, 1)).toBeUndefined();
    ctx.strength.x = 800;
    expect(mindAt(ctx, 1)).toMatchObject({ level: 2 });
    ctx.contest = { kind: 'league', leagueId: 'l', name: 'l' };
    expect(mindAt(ctx, 1)).toBeUndefined();
  });

  it("challenges a wrong Sawa for opponents who aren't there", () => {
    const { ctx, state, round, turns } = table();
    for (const s of [1, 3] as const) Object.assign(state.players[s], { isBot: false, connected: false });
    const [spare] = round.hands[0];
    const card = (id: string) => ({ ...spare, id, rank: id.split('-')[0], suit: id.split('-')[1] }) as typeof spare;
    round.hands = { 0: [card('7-clubs')], 1: [card('A-clubs')], 2: [card('8-hearts')], 3: [card('9-hearts')] };
    Object.assign(round, { mode: 'sun', currentTrick: [], pendingSawa: { seat: 0, deadlineAt: Date.now() + 5000 } });
    state.phase = 'sawa_pending';
    expect(turns.sawaChallenger(ctx)).toBe(1);
    ctx.autoPlaySeats.clear();
    Object.assign(state.players[1], { connected: true });
    Object.assign(state.players[3], { connected: true });
    expect(turns.sawaChallenger(ctx)).toBeUndefined(); // present players decide for themselves
  });
});
