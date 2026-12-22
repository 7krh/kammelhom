import type { QueueStore } from '../store/queueStore.js';

const LOOK_EVERY_MS = 1000;

/** One queue that all servers share. Each change is "read, change, save if nobody else did". */
export abstract class SharedQueue<State> {
  private timer: NodeJS.Timeout;
  private looking: Promise<void> | null = null;
  private lookAgain = false;
  private closed = false;

  constructor(
    private name: string,
    private store: QueueStore,
    private empty: () => State,
    private servers: { queueChanged(): void }
  ) {
    this.timer = setInterval(() => this.look(), LOOK_EVERY_MS).unref();
  }

  /** What time alone changes, and what follows from it. Runs every second and after changes elsewhere. */
  protected abstract lookOnce(): Promise<void>;
  /** Tells this server's players what is new for them. */
  protected abstract tell(q: State): void;

  close(): void {
    this.closed = true;
    clearInterval(this.timer);
  }

  protected async read(): Promise<{ q: State; text: string; version: number }> {
    const { text, version } = await this.store.read();
    return { q: text ? (JSON.parse(text) as State) : this.empty(), text: text ?? '', version };
  }

  /** False if somebody else changed it first. */
  protected async save(text: string, version: number): Promise<boolean> {
    if (!(await this.store.write(text, version))) return false;
    this.servers.queueChanged();
    return true;
  }

  protected async change<T>(run: (q: State) => T): Promise<T> {
    for (let i = 0; i < 30; i++) {
      const { q, text, version } = await this.read();
      const result = run(q);
      const next = JSON.stringify(q);
      if (next === text) return result;
      if (await this.save(next, version)) {
        this.tell(q);
        return result;
      }
      await new Promise((ok) => setTimeout(ok, Math.random() * 10 * (i + 1)));
    }
    throw new Error(`the ${this.name} queue is too busy`);
  }

  /** Looks at the queue now. Calls during a look lead to one more. */
  look(): void {
    if (this.closed) return;
    this.lookAgain = true;
    this.looking ??= (async () => {
      while (this.lookAgain && !this.closed) {
        this.lookAgain = false;
        await this.lookOnce();
      }
    })()
      .catch((err: Error) => console.error(`[${this.name}] queue:`, err.message))
      .finally(() => (this.looking = null));
  }
}
