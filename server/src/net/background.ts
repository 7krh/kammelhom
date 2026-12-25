const running = new Set<Promise<unknown>>();

/** For work whose end nobody waits for. An error goes to the log under `name`. */
export function inBackground(work: Promise<unknown>, name: string): void {
  const done: Promise<unknown> = work
    .catch((err: Error) => console.error(`[${name}]`, err.message))
    .finally(() => running.delete(done));
  running.add(done);
}

/** A Lambda stands still between two requests, so it waits here before it answers, but not for ever. */
export async function backgroundDone(mostMs: number): Promise<void> {
  if (running.size === 0) return;
  let timer: NodeJS.Timeout;
  const late = new Promise((done) => (timer = setTimeout(done, mostMs)));
  await Promise.race([Promise.all(running), late]).finally(() => clearTimeout(timer));
}
