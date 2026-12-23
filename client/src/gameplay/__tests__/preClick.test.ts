import { Card, ClientMatchView, Rank, RuleMode, Suit } from '@kammelhom/engine';
import { describe, expect, it } from 'vitest';
import { computeTableControlsState } from '../controlsState';
import {
  NOTHING_SELECTED,
  QueuedCard,
  decideQueuedCard,
  keepPlayable,
  tapCard,
  tapOnce,
  throwCard,
} from '../preClick';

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
  /** Hokm in this suit, closed double; otherwise Sun. */
  trump?: Suit;
}): ClientMatchView {
  const table = (o.table ?? []).map((id, i) => ({ seat: i + 1, card: c(id) }));
  return {
    phase: 'playing',
    viewerSeat: 0,
    settings: { ruleMode: o.mode },
    players: [0, 1, 2, 3].map((seat) => ({ seat, isBot: seat !== 0 })),
    round: {
      mode: o.trump ? 'hokm' : 'sun',
      trumpSuit: o.trump ?? null,
      hokmOpenMode: 'closed',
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

  it('Free: never breaks a Hokm rule by itself', () => {
    const live = (cards: string[], table: string[]) =>
      view({ mode: FREE, hand: cards, table, trump: 'spades', myTurn: true });
    const known = (cardId: string) => ({ ...early(cardId), hadLeadCard: true });

    const lead = live(['7-spades', 'K-hearts'], []);
    expect(decide(lead, early('7-spades'))).toBe('blocked');
    expect(decide(lead, known('7-spades'))).toBe('blocked');
    expect(decide(lead, early('K-hearts'))).toBe('play');

    const overtrump = live(['7-spades', 'J-spades'], ['9-spades']);
    expect(decide(overtrump, early('7-spades'))).toBe('blocked');
    expect(decide(overtrump, early('J-spades'))).toBe('play');

    const mustCut = live(['7-hearts', '7-spades'], ['9-clubs']);
    expect(decide(mustCut, early('7-hearts'))).toBe('blocked');
    expect(decide(mustCut, known('7-hearts'))).toBe('play');
    expect(decide(mustCut, early('7-spades'))).toBe('play');
  });

  it('is dropped silently when the card is gone', () => {
    expect(decide(view({ mode: GUIDED, hand }), early('8-clubs'))).toBe('cancel');
  });
});

describe('two taps', () => {
  const none = NOTHING_SELECTED;
  const raised = (liftedId: string, queued: QueuedCard | null = null) => ({ liftedId, queued });

  it('raises on the first tap and plays on the second', () => {
    const first = tapCard(none, early('A-spades'), 'play');
    expect(first).toEqual({ next: raised('A-spades'), play: false });
    expect(tapCard(first.next, early('A-spades'), 'play')).toEqual({ next: none, play: true });
  });

  it('moves to another card without playing it', () => {
    expect(tapCard(raised('A-spades'), early('K-hearts'), 'play')).toEqual({
      next: raised('K-hearts'),
      play: false,
    });
  });

  it('queues before the turn, and a third tap takes it back to raised', () => {
    const queued = tapCard(raised('A-spades'), early('A-spades'), 'queue').next;
    expect(queued).toEqual({ liftedId: null, queued: early('A-spades') });
    expect(tapCard(queued, early('A-spades'), 'queue').next).toEqual(raised('A-spades'));
  });

  it('keeps the queued card while another is looked at, until that one is queued', () => {
    const looking = tapCard({ liftedId: null, queued: early('A-spades') }, early('K-hearts'), 'queue').next;
    expect(looking).toEqual(raised('K-hearts', early('A-spades')));
    expect(tapCard(looking, early('K-hearts'), 'queue').next.queued?.cardId).toBe('K-hearts');
  });

  it('remembers the lead of the second tap, not the first', () => {
    const sel = tapCard(none, early('A-spades'), 'queue').next;
    const seen = { ...early('A-spades'), hadLeadCard: true };
    expect(tapCard(sel, seen, 'queue').next.queued).toEqual(seen);
  });

  it('a throw needs no first tap', () => {
    expect(throwCard(none, early('A-spades'), 'play').play).toBe(true);
    expect(throwCard(none, early('A-spades'), 'queue').next.queued).toEqual(early('A-spades'));
  });

  it('stays raised when the turn comes, and lowers once the card cannot be played', () => {
    const sel = raised('A-spades');
    expect(keepPlayable(sel, ['A-spades', 'K-hearts'])).toBe(sel);
    expect(keepPlayable(sel, ['K-hearts'])).toEqual(none);
  });
});

it('with one tap: plays or queues at once, and a second tap takes a queued card back', () => {
  const card = early('K-hearts');
  expect(tapOnce(NOTHING_SELECTED, card, 'play')).toEqual({ next: NOTHING_SELECTED, play: true });
  const queued = tapOnce(NOTHING_SELECTED, card, 'queue');
  expect(queued).toEqual({ next: { liftedId: null, queued: card }, play: false });
  expect(tapOnce(queued.next, card, 'queue')).toEqual({ next: NOTHING_SELECTED, play: false });
  expect(tapOnce(NOTHING_SELECTED, card, 'none').next.liftedId).toBe('K-hearts');
});
