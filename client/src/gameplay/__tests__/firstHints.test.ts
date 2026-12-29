import { describe, expect, it } from 'vitest';
import type { ClientMatchView, Suit } from '@kammelhom/engine';
import { TableControlsState } from '../controlsState';
import { nextHint } from '../firstHints';

const card = (suit: Suit, rank = 'K') => ({ id: `${rank}-${suit}`, suit, rank });
const at = (round: object) =>
  ({ viewerSeat: 0, round: { currentTrick: [], completedTricks: [], placedProjectsBySeat: {}, myHand: [], trumpSuit: null, ...round } }) as unknown as ClientMatchView;
const controls = (over: { bids?: string[]; phase?: string; play?: boolean; projects?: boolean; dimmed?: string[] }) =>
  ({
    bidding: { isLiveTurn: Boolean(over.bids), biddingPhase: over.phase ?? 'r1_fresh', buttons: (over.bids ?? []).map((action) => ({ action })) },
    playing: { projectsButton: { enabled: Boolean(over.projects) } },
    hand: { canPlayCardNow: Boolean(over.play), dimmedCardIds: over.dimmed ?? [] },
  }) as unknown as TableControlsState;

describe('first match hints', () => {
  it('says nothing while others play', () => {
    expect(nextHint(at({}), controls({}), [])).toBeNull();
  });

  it('explains buying, one hint a turn', () => {
    const c = controls({ bids: ['pass', 'hokm', 'sun'] });
    expect(nextHint(at({}), c, [])).toBe('buy');
    expect(nextHint(at({}), c, ['buy'])).toBe('kinds');
    expect(nextHint(at({}), c, ['buy', 'kinds'])).toBeNull();
    expect(nextHint(at({}), controls({ bids: ['pass', 'sun', 'double'], phase: 'hokm_ask' }), [])).toBe('ask');
  });

  it('explains dark cards only for the reason they are dark', () => {
    const led = { currentTrick: [{ card: card('hearts') }], trumpSuit: 'spades' };
    const follow = at({ ...led, myHand: [card('hearts', '9'), card('clubs')] });
    expect(nextHint(follow, controls({ play: true, dimmed: ['K-clubs'] }), ['tap'])).toBe('follow');
    const trump = at({ ...led, myHand: [card('spades'), card('clubs')] });
    expect(nextHint(trump, controls({ play: true, dimmed: ['K-clubs'] }), ['tap'])).toBe('trump');
    expect(nextHint(follow, controls({ play: true }), ['tap'])).toBeNull();
  });

  it('tells whose trick it was', () => {
    const after = (winnerSeat: number) => at({ completedTricks: [{ winnerSeat }] });
    const c = controls({ play: true });
    expect(nextHint(after(2), c, ['tap'])).toBe('partner');
    expect(nextHint(after(0), c, ['tap'])).toBe('lead');
    expect(nextHint(after(1), c, ['tap'])).toBeNull();
  });
});
