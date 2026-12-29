import React from 'react';

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** The connection is back, or a second has passed. */
const online = () =>
  navigator.onLine ? pause(1000) : new Promise((ok) => window.addEventListener('online', ok, { once: true }));

/** Like React's own, but a part that did not load because the connection dropped is asked for again.
 *  After `ready()` it is drawn at once. Otherwise React shows the waiting text for 300 ms, even when the part is already here. */
export function lazy<C extends React.ComponentType<any>>(load: () => Promise<{ default: C }>) {
  const attempt = async (triesLeft: number): Promise<{ default: C }> => {
    try {
      return await load();
    } catch (err) {
      if (triesLeft === 0) throw err;
      await online();
      return attempt(triesLeft - 1);
    }
  };
  let here: { default: C } | undefined;
  const now = { then: (ok: (part: typeof here) => void) => ok(here) } as unknown as Promise<{ default: C }>;
  const ready = () => void load().then((part) => (here = part), () => {});
  return Object.assign(React.lazy(() => (here ? now : attempt(5))), { ready });
}
