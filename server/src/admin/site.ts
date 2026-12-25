import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  FILL_SECONDS,
  FOREVER,
  MOST_PLANS,
  PLAY_MODES,
  staffCan,
  TURN_SECONDS,
  type OnlineFailure,
  type PlayMode,
  type PlaySettings,
  type SiteMessage,
  type SiteNotice,
  type SitePlan,
  type SiteState,
} from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { config } from '../config.js';
import { cleanText } from '../net/parse.js';
import { isOneWord, setExtraWords } from '../net/words.js';
import { parseHours } from '../ranked/hours.js';
import type { Db, Item } from '../store/db.js';
import { actorOf, may, type Actor } from './gate.js';
import type { AdminLog, LogEntry } from './log.js';

type SiteItem = Item & Omit<SiteState, 'play' | 'plans'> & Partial<SiteState> & { /** From before each way to play had its own. */ paused?: boolean };
const KEY = { pk: 'SITE', sk: 'SITE' };
const usualPlay = (): PlaySettings => ({ rankedHours: parseHours(config.rankedHours), turnSec: 15, fillSec: 15 });
const REREAD_MS = 30_000;
const MESSAGE_LENGTH = 200;
const MOST_WORDS = 200;

/** For the table screens, which show the text of the server. */
export const PAUSED: OnlineFailure & { error: string } = {
  ok: false,
  code: 'PAUSED',
  error: 'وقّفنا هذا اللعب شوي. تقدر تلعب ضد الكمبيوتر.',
};

/** What staff set for the whole site. Every server keeps a copy, and the last one stays when the database is away. */
export class Site {
  private state: SiteState = { message: null, closed: [], words: [], play: usualPlay(), plans: [] };
  /** The notice everybody has. */
  private shown = JSON.stringify(this.notice);
  private version = 0;
  private readAt = 0;
  private timer: NodeJS.Timeout | undefined;

  /** Without `rereads` nothing happens by itself: call `refresh` before using it. */
  constructor(private db: Db, private onChange: () => void, private tellOthers: () => void, rereads = true) {
    if (!rereads) return;
    this.timer = setInterval(() => void this.load(), REREAD_MS).unref();
    void this.load();
  }

  /** Reads it again when that was a while ago. */
  async refresh(): Promise<void> {
    if (Date.now() - this.readAt < REREAD_MS) return;
    this.readAt = Date.now();
    await this.load();
  }

  isClosed(mode: PlayMode): boolean {
    return this.state.closed.includes(mode) || this.running.some((p) => p.closed.includes(mode));
  }

  get play(): PlaySettings {
    return this.state.play;
  }

  private get running(): SitePlan[] {
    const now = Date.now();
    return this.state.plans.filter((p) => p.from <= now && now < p.until);
  }

  get notice(): SiteNotice {
    const { message } = this.state;
    const planned = this.running.find((p) => p.message);
    return {
      message: planned ? { ...planned.message!, until: planned.until } : message && (message.until ?? Infinity) > Date.now() ? message : null,
      closed: PLAY_MODES.filter((m) => this.isClosed(m)),
    };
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
    this.show(); // a message can end and a plan can begin without a change
  }

  /** An answer that took long may be older than what is known. */
  private use(item: SiteItem | null): void {
    if (!item || item.v! <= this.version) return;
    const { message, paused, closed = paused ? [...PLAY_MODES] : [], words, play = usualPlay(), plans = [] } = item;
    this.state = { message, closed, words, play, plans };
    this.version = item.v!;
    setExtraWords(words);
    this.show();
  }

  private show(): void {
    const now = JSON.stringify(this.notice);
    if (now === this.shown) return;
    this.shown = now;
    this.onChange();
  }

  /** The latest, also when another server changed it a moment ago. */
  async read(): Promise<SiteState> {
    this.use(await this.db.get<SiteItem>(KEY));
    return this.state;
  }

  async save(asked: Asked, by: Actor, log: AdminLog): Promise<SiteState | null> {
    for (let i = 0; i < 10; i++) {
      const now = await this.read();
      const { play = now.play, plans = now.plans } = asked;
      const next: SiteState = { ...asked, play, plans: plans.filter((p) => p.until > Date.now()) };
      if (!isDeepStrictEqual(play, now.play) && !staffCan(by.role, 'settings')) return null;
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

type Asked = Omit<SiteState, 'play' | 'plans'> & Partial<SiteState>;

/** What the log says about it. A pause has an end like a ban: 0 when it was lifted. */
function changes(old: SiteState, next: SiteState): LogEntry[] {
  const out: LogEntry[] = [];
  const parts = (m: SiteMessage | null) => JSON.stringify([m?.ar, m?.en, m?.until]);
  if (parts(old.message) !== parts(next.message)) {
    out.push({ action: 'message', text: next.message ? `${next.message.ar}\n${next.message.en}` : undefined, until: next.message?.until });
  }
  for (const mode of PLAY_MODES) {
    const isClosed = next.closed.includes(mode);
    if (old.closed.includes(mode) !== isClosed) out.push({ action: 'pause', text: mode, until: isClosed ? FOREVER : 0 });
  }
  if (!isDeepStrictEqual(old.play, next.play)) {
    const { rankedHours: hours, turnSec, fillSec } = next.play;
    out.push({ action: 'play', text: `${hours ? `${hours.from}-${hours.to}` : '0-24'} · ${turnSec}s · ${fillSec}s` });
  }
  const planText = (p: SitePlan) => [p.message?.ar, p.message?.en, ...p.closed].filter(Boolean).join('\n');
  for (const p of next.plans) if (!old.plans.some((o) => o.id === p.id)) out.push({ action: 'plan', text: planText(p), until: p.until });
  for (const p of old.plans) {
    if (p.until > Date.now() && !next.plans.some((o) => o.id === p.id)) out.push({ action: 'plan', text: planText(p), until: 0 });
  }
  const added = next.words.filter((w) => !old.words.includes(w)).map((w) => `+${w}`);
  const removed = old.words.filter((w) => !next.words.includes(w)).map((w) => `-${w}`);
  if (added.length + removed.length > 0) out.push({ action: 'words', text: [...added, ...removed].join(' ').slice(0, 1000) });
  return out;
}

/** Null: not good. */
function parseMessage(v: unknown): Pick<SiteMessage, 'ar' | 'en'> | null {
  const { ar, en } = (v ?? {}) as Record<string, unknown>;
  const clean = { ar: cleanText(ar, MESSAGE_LENGTH), en: cleanText(en, MESSAGE_LENGTH) };
  return clean.ar && clean.en ? clean : null;
}

const areModes = (v: unknown): v is PlayMode[] => Array.isArray(v) && v.every((m) => PLAY_MODES.includes(m));

function parsePlay(v: unknown): PlaySettings | null {
  const { rankedHours: hours, turnSec, fillSec } = (v ?? {}) as Partial<PlaySettings>;
  if (!TURN_SECONDS.includes(turnSec!) || !FILL_SECONDS.includes(fillSec!) || hours === undefined) return null;
  if (hours === null) return { rankedHours: null, turnSec: turnSec!, fillSec: fillSec! };
  const { from, to } = hours;
  if (![from, to].every(Number.isInteger) || from < 0 || from > 23 || to < 0 || to > 24 || from === to) return null;
  return { rankedHours: { from, to }, turnSec: turnSec!, fillSec: fillSec! };
}

function parsePlan(v: unknown): SitePlan | null {
  const { id, from, until, message, closed } = (v ?? {}) as Record<string, unknown>;
  const text = message === null ? null : parseMessage(message);
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(until) || (from as number) >= (until as number)) return null;
  if (!areModes(closed) || (message !== null && !text) || (!text && closed.length === 0)) return null;
  return {
    id: typeof id === 'string' && /^[\w-]{8,40}$/.test(id) ? id : randomUUID(),
    from: from as number,
    until: until as number,
    message: text,
    closed: PLAY_MODES.filter((m) => closed.includes(m)),
  };
}

function parseSite(body: unknown): Asked | null {
  const { message, closed, words, play, plans } = (body ?? {}) as Record<string, unknown>;
  if (!areModes(closed) || !Array.isArray(words) || words.length > MOST_WORDS) return null;
  let shown: SiteMessage | null = null;
  if (message !== null) {
    const { until } = (message ?? {}) as Record<string, unknown>;
    const text = parseMessage(message);
    if (!text || (until !== undefined && !Number.isSafeInteger(until))) return null;
    shown = { ...text, ...(until !== undefined && { until: until as number }) };
  }
  const clean = [...new Set(words.map((w) => cleanText(w, 41)))];
  if (!clean.every((w) => w.length >= 2 && w.length <= 40 && isOneWord(w))) return null;
  const rules = play === undefined ? undefined : parsePlay(play);
  const planned = plans === undefined ? undefined : Array.isArray(plans) && plans.length <= MOST_PLANS ? plans.map(parsePlan) : null;
  if (rules === null || planned === null || planned?.includes(null)) return null;
  return {
    message: shown,
    closed: PLAY_MODES.filter((m) => closed.includes(m)),
    words: clean,
    ...(rules && { play: rules }),
    ...(planned && { plans: planned as SitePlan[] }),
  };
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
    const saved = await site.save(next, actorOf(req), log);
    if (!saved) return fail(res, 'NOT_ALLOWED');
    res.json({ ok: true, site: saved });
  }));

  return router;
}
