/** The answer and how long it took, or null if there was none in time. */
export async function timed<T>(ask: () => Promise<T>, mostMs = 2000): Promise<{ ms: number; answer: T } | null> {
  const start = performance.now();
  let timer: NodeJS.Timeout;
  const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), mostMs)));
  const answer = ask().then((a) => ({ ms: Math.round(performance.now() - start), answer: a }), () => null);
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}
