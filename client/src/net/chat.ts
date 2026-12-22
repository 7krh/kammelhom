import type { Seat } from '@kammelhom/engine';
import type { ChatMessage } from './useGameSocket';

/**
 * Whether the newest message deserves a sound: written by someone else since the last look.
 * `lastId` is undefined right after joining, when the whole list is old. Spectators have no seat,
 * so they only hear the players.
 */
export function shouldPing(
  newest: ChatMessage | undefined,
  lastId: string | null | undefined,
  mySeat: Seat | undefined
): boolean {
  return Boolean(
    newest && !newest.isSystem && lastId !== undefined && newest.id !== lastId && newest.seat !== mySeat
  );
}
