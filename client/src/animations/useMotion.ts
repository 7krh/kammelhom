import { settings, useSettings } from '../settings';

/** The player, or their device, asked for no big effects. */
export const isCalm = (): boolean =>
  settings().motion === 'calm' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useCalm(): boolean {
  useSettings();
  return isCalm();
}
