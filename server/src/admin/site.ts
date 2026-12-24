import { Router } from 'express';
import { FOREVER, type OnlineFailure, type SiteMessage, type SiteNotice, type SiteState } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { cleanText } from '../net/parse.js';
import { isOneWord, setExtraWords } from '../net/words.js';
import type { Db, Item } from '../store/db.js';
import { actorOf, may, type Actor } from './gate.js';
import type { AdminLog, LogEntry } from './log.js';

type SiteItem = Item & SiteState;
const KEY = { pk: 'SITE', sk: 'SITE' };
const REREAD_MS = 30_000;
const MESSAGE_LENGTH = 200;
const MOST_WORDS = 200;

/** For the table screens, which show the text of the server. */
export const PAUSED: OnlineFailure & { error: string } = {
  ok: false,
  code: 'PAUSED',
  error: 'وقّفنا اللعب مع الناس شوي. تقدر تلعب ضد الكمبيوتر.',
};

/** What staff set for the whole site. Every server keeps a copy, and the last one stays when the database is away. */
export class Site {
  private state: SiteState = { message: null, paused: false, words: [] };
  private version = 0;
  private timer = setInterval(() => void this.load(), REREAD_MS).unref();

  constructor(private db: Db, private onChange: () => void, private tellOthers: () => void) {
    void this.load();
  }

  get paused(): boolean {
    return this.state.paused;
  }

  get notice(): SiteNotice {
    return { message: this.state.message, paused: this.state.paused };
  }

  close(): void {
    clearInterval(this.timer);
  }

  async load(): Promise<void> {
    try {
      this.use(await this.db.get<SiteItem>(KEY));
    } catch (err) {
      console.error('[site] could not read it:', (err as Error).message);
    }
  }

  /** An answer that took long may be older than what is known. */
  private use(item: SiteItem | null): void {
    if (!item || item.v! <= this.version) return;
    const { message, paused, words } = item;
    const before = JSON.stringify(this.notice);
    this.state = { message, paused, words };
    this.version = item.v!;
    setExtraWords(words);
    if (JSON.stringify(this.notice) !== before) this.onChange();
  }

  /** The latest, also when another server changed it a moment ago. */
  async read(): Promise<SiteState> {
    this.use(await this.db.get<SiteItem>(KEY));
    return this.state;
  }

  async save(next: SiteState, by: Actor, log: AdminLog): Promise<SiteState> {
    for (let i = 0; i < 10; i++) {
      const now = await this.read();
      const news = changes(now, next);
      if (news.length === 0) return now;
      const { version } = this;
      const item: SiteItem = { ...KEY, ...next };
      const lines = news.map((entry) => ({ put: log.line(by, entry), expect: 'new' as const }));
      if (!(await this.db.write({ put: item, expect: version || 'new' }, ...lines))) continue;
      this.use({ ...item, v: version + 1 });
      this.tellOthers();
      return next;
    }
    throw new Error('too many changes of the site at once');
  }
}

/** What the log says about it. A pause has an end like a ban: 0 when it was lifted. */
function changes(old: SiteState, next: SiteState): LogEntry[] {
  const out: LogEntry[] = [];
  if (JSON.stringify([old.message?.ar, old.message?.en]) !== JSON.stringify([next.message?.ar, next.message?.en])) {
    out.push({ action: 'message', text: next.message ? `${next.message.ar}\n${next.message.en}` : undefined });
  }
  if (old.paused !== next.paused) out.push({ action: 'pause', until: next.paused ? FOREVER : 0 });
  const added = next.words.filter((w) => !old.words.includes(w)).map((w) => `+${w}`);
  const removed = old.words.filter((w) => !next.words.includes(w)).map((w) => `-${w}`);
  if (added.length + removed.length > 0) out.push({ action: 'words', text: [...added, ...removed].join(' ').slice(0, 1000) });
  return out;
}

function parseSite(body: unknown): SiteState | null {
  const { message, paused, words } = (body ?? {}) as Record<string, unknown>;
  if (typeof paused !== 'boolean' || !Array.isArray(words) || words.length > MOST_WORDS) return null;
  let shown: SiteMessage | null = null;
  if (message !== null) {
    if (typeof message !== 'object') return null;
    const { ar, en } = message as Record<string, unknown>;
    shown = { ar: cleanText(ar, MESSAGE_LENGTH), en: cleanText(en, MESSAGE_LENGTH) };
    if (!shown.ar || !shown.en) return null;
  }
  const clean = [...new Set(words.map((w) => cleanText(w, 41)))];
  if (!clean.every((w) => w.length >= 2 && w.length <= 40 && isOneWord(w))) return null;
  return { message: shown, paused, words: clean };
}

export function siteRoutes(site: Site, log: AdminLog): Router {
  const router = Router();
  router.use('/site', may('site'));

  router.get('/site', handle(async (_req, res) => {
    res.json({ ok: true, site: await site.read() });
  }));

  router.put('/site', handle(async (req, res) => {
    const next = parseSite(req.body);
    if (!next) return fail(res, 'INVALID');
    res.json({ ok: true, site: await site.save(next, actorOf(req), log) });
  }));

  return router;
}
