import { ClientMatchView, getLegalCards } from '@kammelhom/engine';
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
  const leading = round.currentTrick.length === 0;
  if (!leading && queued.hadLeadCard && queued.trickIndex === round.currentTrickIndex) return 'play';
  const { legalCards } = getLegalCards(
    round.myHand,
    match.viewerSeat,
    round.currentTrick,
    round.mode!,
    round.trumpSuit,
    round.hokmOpenMode
  );
  return legalCards.some((c) => c.id === card.id) ? 'play' : 'blocked';
}

/** The hand's two-tap state. A raised card is only looked at; the queued one will be played by itself. */
export interface HandSelection {
  liftedId: string | null;
  queued: QueuedCard | null;
}

export const NOTHING_SELECTED: HandSelection = { liftedId: null, queued: null };

/** What the second tap would do right now. `none`: nothing, the card just stays raised. */
export type SecondTap = 'play' | 'queue' | 'none';

/** The first tap raises a card, the second plays or queues it, and a queued card goes back to raised. */
export function tapCard(
  sel: HandSelection,
  card: QueuedCard,
  secondTap: SecondTap
): { next: HandSelection; play: boolean } {
  const { cardId } = card;
  if (sel.queued?.cardId === cardId) return { next: { liftedId: cardId, queued: null }, play: false };
  if (sel.liftedId !== cardId) return { next: { ...sel, liftedId: cardId }, play: false };
  return throwCard(sel, card, secondTap);
}

/** For players who want one tap to play or queue a card. A second tap takes a queued one back. */
export function tapOnce(
  sel: HandSelection,
  card: QueuedCard,
  tap: SecondTap
): { next: HandSelection; play: boolean } {
  if (sel.queued?.cardId === card.cardId) return { next: NOTHING_SELECTED, play: false };
  return tap === 'none' ? tapCard(sel, card, tap) : throwCard(sel, card, tap);
}

/** Thrown upwards: the same as the second tap, whatever was raised before. */
export function throwCard(
  sel: HandSelection,
  card: QueuedCard,
  secondTap: SecondTap
): { next: HandSelection; play: boolean } {
  if (secondTap === 'play') return { next: NOTHING_SELECTED, play: true };
  if (secondTap === 'queue') return { next: { liftedId: null, queued: card }, play: false };
  return { next: sel, play: false };
}

/** Lowers a card that left the hand or can no longer be played. Returns the same object if nothing changed. */
export function keepPlayable(sel: HandSelection, playableIds: readonly string[]): HandSelection {
  const { liftedId } = sel;
  return liftedId && !playableIds.includes(liftedId) ? { ...sel, liftedId: null } : sel;
}
