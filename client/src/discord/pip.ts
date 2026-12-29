import { useSyncExternalStore } from 'react';

/** What Discord calls its three ways to show the game. */
export type DiscordLayout = 'focused' | 'pip' | 'grid';

/** Null until Discord says it: it only tells when it changes, and never on dev. */
let layout: DiscordLayout | null = null;
let shown = false;
let inDiscord = false;
const listeners = new Set<() => void>();

/** Discord's little floating window, by its size: no phone is this small, not even with its keyboard open. */
export const isTinyWindow = (width: number, height: number): boolean =>
  width < 230 || (width <= 460 && height <= 280 && width / height > 1.5);

const update = () => {
  const next = inDiscord && (layout === 'pip' || (layout !== 'focused' && isTinyWindow(window.innerWidth, window.innerHeight)));
  if (next === shown) return;
  shown = next;
  document.documentElement.toggleAttribute('data-pip', next);
  listeners.forEach((tell) => tell());
};

export function tellDiscordLayout(next: DiscordLayout | null): void {
  layout = next;
  update();
}

export function watchPip(isDiscord: boolean): void {
  inDiscord = isDiscord;
  window.addEventListener('resize', update);
  update();
}

/** True while the game is only looked at in Discord's little window: a tap there opens the game again and never reaches it. */
export const usePip = (): boolean =>
  useSyncExternalStore((tell) => {
    listeners.add(tell);
    return () => listeners.delete(tell);
  }, () => shown);
