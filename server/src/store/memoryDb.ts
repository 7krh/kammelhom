import fs from 'node:fs';
import path from 'node:path';
import { isLive, type Db, type Item, type Key, type Page, type QueryOptions, type Write } from './db.js';

const id = ({ pk, sk }: Key) => JSON.stringify([pk, sk]);

/** For tests and for playing on one computer. With `file`, everything is still there after a restart. */
export class MemoryDb implements Db {
  private items = new Map<string, Item>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private file?: string) {
    if (!file || !fs.existsSync(file)) return;
    for (const item of JSON.parse(fs.readFileSync(file, 'utf8')) as Item[]) this.items.set(id(item), item);
  }

  private live(key: Key): Item | undefined {
    const item = this.items.get(id(key));
    return item && isLive(item) ? item : undefined;
  }

  async get<T extends Item>(key: Key): Promise<T | null> {
    return structuredClone((this.live(key) as T | undefined) ?? null);
  }

  private page<T extends Item>(group: 'pk' | 'gpk', order: 'sk' | 'gsk', value: string, o: QueryOptions): Page<T> {
    const place = (i: Item) => JSON.stringify([i[order], i.pk, i.sk]);
    const found = [...this.items.values()]
      .filter((i) => i[group] === value && i[order] !== undefined && isLive(i) && i[order]!.startsWith(o.prefix ?? ''))
      .sort((a, b) => (place(a) < place(b) ? -1 : 1));
    if (o.reverse) found.reverse();
    const from = o.after ? found.findIndex((i) => (o.reverse ? place(i) < o.after! : place(i) > o.after!)) : 0;
    const items = from < 0 ? [] : found.slice(from, from + (o.limit ?? 100));
    const more = from >= 0 && from + items.length < found.length;
    return { items: structuredClone(items) as T[], next: more ? place(items[items.length - 1]) : undefined };
  }

  async query<T extends Item>(pk: string, options: QueryOptions = {}): Promise<Page<T>> {
    return this.page('pk', 'sk', pk, options);
  }

  async queryIndex<T extends Item>(gpk: string, options: QueryOptions = {}): Promise<Page<T>> {
    return this.page('gpk', 'gsk', gpk, options);
  }

  async write(...writes: Write[]): Promise<boolean> {
    // DynamoDB refuses these too, so tests must find them
    const keys = writes.map((w) => id('put' in w ? w.put : 'remove' in w ? w.remove : w.check));
    if (keys.length > 100) throw new Error('more than 100 items in one write');
    if (new Set(keys).size < keys.length) throw new Error('an item is written or checked more than once');
    for (const w of writes) {
      if (w.expect === undefined) continue;
      const now = this.live('put' in w ? w.put : 'remove' in w ? w.remove : w.check);
      if (w.expect === 'new' ? now : now?.v !== w.expect) return false;
    }
    for (const w of writes) {
      if ('remove' in w) this.items.delete(id(w.remove));
      if ('put' in w) this.items.set(id(w.put), { ...structuredClone(w.put), v: (this.live(w.put)?.v ?? 0) + 1 });
    }
    this.timer ??= this.file ? setTimeout(() => this.flush(), 1000).unref() : null;
    return true;
  }

  /** Writes the file now. */
  flush(): void {
    if (!this.timer || !this.file) return;
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify([...this.items.values()].filter((i) => isLive(i))));
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.error('[db] could not save', err);
    }
  }
}
