import { createMatchState, startMatch, type Phase } from '@kammelhom/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeBot } from '../src/rooms/seats.js';
import { RoomTurns } from '../src/rooms/turns.js';
import type { RoomContext } from '../src/rooms/types.js';

describe('turn clock', () => {
  afterEach(() => vi.useRealTimers());

  // Someone joining or leaving re-plans the next move; the pause must still end by itself.
  it.each<[Phase, 'sawaTimer' | 'qaydTimer' | 'trickRevealTimer']>([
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
    } as unknown as RoomContext;
    const out = { broadcastAll: vi.fn(), broadcastMeta: vi.fn(), broadcastRoomList: vi.fn(), recordStatsIfMatchOver: vi.fn() };

    new RoomTurns(out).scheduleNextAction(ctx);
    vi.advanceTimersByTime(1000);
    expect(ended).toHaveBeenCalledOnce();
  });
});
