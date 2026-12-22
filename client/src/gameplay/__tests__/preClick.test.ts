import { Card, ClientMatchView, Rank, RuleMode, Suit } from '@kammelhom/engine';
import { describe, expect, it } from 'vitest';
import { computeTableControlsState } from '../controlsState';
import { QueuedCard, decideQueuedCard } from '../preClick';

const c = (id: string): Card => {
  const [rank, suit] = id.split('-') as [Rank, Suit];
  return { id, rank, suit };
};

function view(o: {
  mode: RuleMode;
  hand: string[];
  table?: string[];
  myTurn?: boolean;
  legal?: string[];
}): ClientMatchView {
  const table = (o.table ?? []).map((id, i) => ({ seat: i + 1, card: c(id) }));
  return {
    phase: 'playing',
    viewerSeat: 0,
    settings: { ruleMode: o.mode },
    players: [0, 1, 2, 3].map((seat) => ({ seat, isBot: seat !== 0 })),
    round: {
      mode: 'sun',
      biddingPhase: 'settled',
      turnSeat: o.myTurn ? 0 : 3,
      currentTrickIndex: 2,
      currentTrick: table,
      completedTricks: [{}, {}],
      declaredProjects: { 0: [], 1: [], 2: [], 3: [] },
      myHand: o.hand.map(c),
      legalCardIds: o.legal ?? [],
    },
  } as unknown as ClientMatchView;
}

const decide = (v: ClientMatchView, queued: QueuedCard) =>
  decideQueuedCard(v, computeTableControlsState(v).hand, queued);
const early = (cardId: string): QueuedCard => ({ cardId, trickIndex: 2, hadLeadCard: false });
const [GUIDED, FREE] = ['guided', 'qayd'] as RuleMode[];

describe('pre-selected card', () => {
  const hand = ['K-hearts', '7-hearts', 'A-spades'];

  it('waits for the turn, then plays', () => {
    for (const mode of [GUIDED, FREE]) {
      expect(decide(view({ mode, hand }), early('A-spades'))).toBe('wait');
      expect(
        decide(view({ mode, hand, myTurn: true, legal: hand }), early('A-spades'))
      ).toBe('play');
    }
  });

  it('Limited: releases an illegal card as soon as the lead shows, before our turn', () => {
    const v = view({ mode: GUIDED, hand, table: ['9-hearts'] });
    expect(computeTableControlsState(v).hand.dimmedCardIds).toEqual(['A-spades']);
    expect(decide(v, early('A-spades'))).toBe('blocked');
    expect(decide(v, early('K-hearts'))).toBe('wait');
  });

  it('Limited: never dims early when we are void in the led suit', () => {
    const v = view({ mode: GUIDED, hand, table: ['9-clubs'] });
    expect(computeTableControlsState(v).hand.dimmedCardIds).toEqual([]);
  });

  it('Free: never dims, blocks an accidental cut, allows a deliberate one', () => {
    const waiting = view({ mode: FREE, hand, table: ['9-hearts'] });
    expect(computeTableControlsState(waiting).hand.dimmedCardIds).toEqual([]);
    const live = view({ mode: FREE, hand, table: ['9-hearts'], myTurn: true });
    expect(decide(live, early('A-spades'))).toBe('blocked');
    expect(decide(live, { ...early('A-spades'), hadLeadCard: true })).toBe('play');
  });

  it('is dropped silently when the card is gone', () => {
    expect(decide(view({ mode: GUIDED, hand }), early('8-clubs'))).toBe('cancel');
  });
});
