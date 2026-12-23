import { useSyncExternalStore } from 'react';
import { soundEngine } from '../../audio/sounds';

/** One answer for the menu, the waiting room, the table and the settings. */
export const useMuted = (): boolean =>
  useSyncExternalStore(
    (tell) => soundEngine.onMuted(tell),
    () => soundEngine.muted
  );

export const toggleMuted = (): void => soundEngine.setMuted(!soundEngine.muted);
