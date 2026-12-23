import React from 'react';

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** The connection is back, or a second has passed. */
const online = () =>
  navigator.onLine ? pause(1000) : new Promise((ok) => window.addEventListener('online', ok, { once: true }));

/** Like React's own, but a part that did not load because the connection dropped is asked for again. */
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
  return React.lazy(() => attempt(5));
}
