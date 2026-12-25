import { useSyncExternalStore } from 'react';

/** Whether the game server is out of reach while the rest of the site may well work. */
let resting = false;
const listeners = new Set<() => void>();

export const isLiveResting = (): boolean => resting;
export function setLiveResting(now: boolean): void {
  if (now === resting) return;
  resting = now;
  listeners.forEach((l) => l());
}
export const useLiveResting = (): boolean =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isLiveResting
  );

/** So long without a connection is more than a hiccup, or than the 5 seconds we wait after a server hung up. */
const RESTING_AFTER_MS = 12_000;

/** Call `lost` when there is no connection and `back` when there is one again. */
export function watchLive() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    // Without internet it is not the server's fault
    if (navigator.onLine) return setLiveResting(true);
    timer = setTimeout(look, RESTING_AFTER_MS);
  };
  const back = () => {
    clearTimeout(timer);
    timer = undefined;
    setLiveResting(false);
  };
  return { lost: () => void (timer ??= setTimeout(look, RESTING_AFTER_MS)), back };
}
