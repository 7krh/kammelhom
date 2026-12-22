/** One text that all servers share. It is only replaced by someone who has seen its latest version. */
export interface QueueStore {
  read(): Promise<{ text: string | null; version: number }>;
  /** False if somebody else was faster and nothing was saved. */
  write(text: string, version: number): Promise<boolean>;
}

/** For one server, and for tests where several servers share it. */
export class MemoryQueueStore implements QueueStore {
  private text: string | null = null;
  private version = 0;

  async read(): Promise<{ text: string | null; version: number }> {
    return { text: this.text, version: this.version };
  }

  async write(text: string, version: number): Promise<boolean> {
    if (version !== this.version) return false;
    this.text = text;
    this.version += 1;
    return true;
  }
}
