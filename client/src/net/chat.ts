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

/**
 * Gives what was added to a list since the last look. Nothing is new in the first list after
 * joining, or in the first one after the connection was lost.
 */
export function createNewsReader<T extends { id: string }>() {
  let seen: Set<string> | null = null;
  let held: readonly T[] | null = null;
  return (list: readonly T[], live: boolean): T[] => {
    if (!live) {
      seen = null;
      held = list;
      return [];
    }
    if (!seen && list === held) return [];
    const known = seen;
    seen = new Set(list.map((item) => item.id));
    return known ? list.filter((item) => !known.has(item.id)) : [];
  };
}

/** Two lines beside the avatar hold about this much. */
const BUBBLE_CHARS = 28;

export const fitsBubble = (text: string): boolean => text.length <= BUBBLE_CHARS;

/** Long enough to read: from 3 to 6 seconds. */
export const readingMs = (text: string): number => Math.min(6000, 2600 + text.length * 60);

export interface ChatGroup {
  id: string;
  senderName: string;
  seat?: Seat;
  isSystem?: boolean;
  messages: ChatMessage[];
}

const SAME_TALK_MS = 5 * 60_000;

/** Puts messages that one person wrote in a row together. */
export function groupChat(chat: readonly ChatMessage[]): ChatGroup[] {
  const groups: ChatGroup[] = [];
  for (const m of chat) {
    const last = groups.at(-1);
    const goesOn =
      last && !m.isSystem && !last.isSystem && last.senderName === m.senderName && last.seat === m.seat &&
      m.createdAt - last.messages.at(-1)!.createdAt < SAME_TALK_MS;
    if (goesOn) last.messages.push(m);
    else groups.push({ id: m.id, senderName: m.senderName, seat: m.seat, isSystem: m.isSystem, messages: [m] });
  }
  return groups;
}
