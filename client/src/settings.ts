import { useSyncExternalStore } from 'react';
import { DEFAULT_TABLE_PREFERENCES, validTablePreferences, type TablePreferences } from '@kammelhom/engine';

const KEY = 'kammelhom.settings';
const watchers = new Set<() => void>();

function stored(): Partial<TablePreferences> {
  try {
    return validTablePreferences(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  } catch {
    return {};
  }
}

let current: TablePreferences = { ...DEFAULT_TABLE_PREFERENCES, ...stored() };

/** styles/clean.css goes by these. */
function dress(): void {
  if (typeof document === 'undefined') return;
  const { dataset } = document.documentElement;
  dataset.look = current.look;
  dataset.cardBack = current.cardBack;
}
dress();

/** What the player has set, for code outside React. */
export const settings = (): TablePreferences => current;

/** Shows and plays with these from now on. Saving them to the account is up to `updatePreferences`. */
export function applySettings(patch: object): void {
  current = { ...current, ...validTablePreferences(patch as Record<string, unknown>) };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private windows may refuse; the account still knows
  }
  dress();
  for (const tell of watchers) tell();
}

export function onSettings(tell: () => void): () => void {
  watchers.add(tell);
  return () => void watchers.delete(tell);
}

export const useSettings = (): TablePreferences => useSyncExternalStore(onSettings, settings, settings);
