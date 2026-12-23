import type { Seat } from '@kammelhom/engine';
import { useSyncExternalStore } from 'react';

const KEY = 'kammelhom.hidden';
const watchers = new Set<() => void>();
let current: { roomId: string; people: readonly string[] } = { roomId: '', people: [] };

/** Spectators have no seat. */
const keyOf = (seat: Seat | undefined, name: string) => `${seat ?? '-'}|${name}`;

/** Brings back who was hidden at this table. The others are forgotten. */
export function openHidden(roomId: string): void {
  if (current.roomId === roomId) return;
  current = { roomId, people: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved?.roomId === roomId && Array.isArray(saved.people)) current = { roomId, people: saved.people };
  } catch {
    // Nobody is hidden then
  }
  for (const tell of watchers) tell();
}

export const isHidden = (seat: Seat | undefined, name: string): boolean => current.people.includes(keyOf(seat, name));

export function toggleHidden(seat: Seat | undefined, name: string): void {
  const key = keyOf(seat, name);
  const people = isHidden(seat, name) ? current.people.filter((p) => p !== key) : [...current.people, key];
  current = { ...current, people };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private windows may refuse; it holds until the page closes
  }
  for (const tell of watchers) tell();
}

/** Draws again when somebody is hidden or shown. */
export const useHidden = (): unknown =>
  useSyncExternalStore(
    (tell) => {
      watchers.add(tell);
      return () => void watchers.delete(tell);
    },
    () => current
  );
