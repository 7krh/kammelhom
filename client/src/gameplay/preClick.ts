import { ClientMatchView } from '@kammelhom/engine';
import { HandPlayabilityState } from './controlsState';

/** A card tapped before the viewer's turn, waiting to be played. */
export interface QueuedCard {
  cardId: string;
  trickIndex: number;
  hadLeadCard: boolean;
}

/**
 * - `wait`: keep it, not our turn yet
 * - `play`: our turn and it is safe to play
 * - `blocked`: it cannot follow the lead; release it and tell the player
 * - `cancel`: the situation is gone (round ended, card already left the hand); release silently
 */
export type QueuedCardDecision = 'wait' | 'play' | 'blocked' | 'cancel';

export function decideQueuedCard(
  match: ClientMatchView,
  hand: HandPlayabilityState,
  queued: QueuedCard
): QueuedCardDecision {
  const round = match.round;
  if (!round || match.phase !== 'playing' || round.awaitingLastTrickFinalize) return 'cancel';
  const card = round.myHand.find((c) => c.id === queued.cardId);
  if (!card) return 'cancel';

  // Limited mode: known-illegal cards are released as soon as the lead is visible, not on our turn.
  if (hand.dimmedCardIds.includes(card.id)) return 'blocked';
  if (!hand.canPlayCardNow) return 'wait';
  if (match.settings.ruleMode !== 'qayd') {
    return hand.playableCardIds.includes(card.id) ? 'play' : 'blocked';
  }

  // Free mode allows illegal plays, but only when the player chose them knowing the lead.
  if (round.currentTrick.length === 0) return 'play';
  if (queued.hadLeadCard && queued.trickIndex === round.currentTrickIndex) return 'play';
  const leadSuit = round.currentTrick[0].card.suit;
  const mustFollow = round.myHand.some((c) => c.suit === leadSuit);
  return !mustFollow || card.suit === leadSuit ? 'play' : 'blocked';
}
