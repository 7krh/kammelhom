import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  FOREVER,
  type AdminAction,
  type AdminLogLine,
  type AdminOverview,
  type AdminPerson,
  type AdminPlayer,
  type AdminReport,
  type MatchKind,
} from '@kammelhom/engine';
import { fail, handle, playerOf } from '../auth/http.js';
import type { LiveSessions } from '../auth/liveSessions.js';
import { isAdmin } from '../auth/sessions.js';
import { cleanText } from '../net/parse.js';
import { limitByAddress } from '../net/rateLimit.js';
import type { Matches, ReportItem } from '../ranked/matches.js';
import type { Counts } from '../rooms/cluster.js';
import { profileKey, seen, type Accounts, type Profile } from '../store/accounts.js';
import { inSeconds, type Db, type Item, type Key } from '../store/db.js';

type LogItem = Item & AdminLogLine;

const LOG = 'ADMIN_LOG';
const KEPT_MS = 365 * 86_400_000;
const logOf = (userId: string): string => `${LOG}#${userId}`;

const personOf = (id: string, profile: Profile | null): AdminPerson => ({
  id,
  name: profile?.displayName ?? '',
  avatarUrl: profile?.avatarUrl,
});

const playerView = (p: Profile): AdminPlayer => ({
  ...personOf(p.userId, p),
  guest: p.methods.length === 0,
  admin: isAdmin(p),
  methods: p.methods.map((m) => m.method),
  stats: p.stats,
  createdAt: p.createdAt,
  lastSeenAt: p.lastSeenAt,
  bannedUntil: p.bannedUntil,
  mutedUntil: p.mutedUntil,
});

const logLine = ({ at, by, about, action, until, oldName }: LogItem): AdminLogLine => ({ at, by, about, action, until, oldName });

const tableKind = (table: string): MatchKind =>
  !table.includes('@') ? 'ranked' : table.startsWith('QUICK-') ? 'quick' : 'friends';

const reportId = ({ pk, sk }: Key): string => Buffer.from(JSON.stringify([pk, sk])).toString('base64url');
function reportKey(id: unknown): Key | null {
  try {
    const [pk, sk] = JSON.parse(Buffer.from(String(id), 'base64url').toString()) as unknown[];
    return typeof pk === 'string' && pk.startsWith('REPORT#') && typeof sk === 'string' ? { pk, sk } : null;
  } catch {
    return null;
  }
}

function parseAction(body: unknown): AdminAction | null {
  const { action, until, name } = (body ?? {}) as Record<string, unknown>;
  if (action === 'rename') {
    const clean = cleanText(name, 24);
    return clean ? { action, name: clean } : null;
  }
  if (action !== 'ban' && action !== 'mute') return null;
  const isTime = typeof until === 'number' && Number.isSafeInteger(until) && until >= 0 && until <= FOREVER;
  return isTime ? { action, until } : null;
}

const textOf = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** What the people who run the game see and do. Every action is written down together with its effect. */
export function createAdminRouter(db: Db, accounts: Accounts, matches: Matches, live: LiveSessions, counts: () => Counts): Router {
  const router = Router();
  router.use('/admin', limitByAddress(), (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (playerOf(req)?.admin) next();
    else fail(res, 'NOT_ALLOWED');
  });

  router.get('/admin/overview', handle(async (_req, res) => {
    const [days, reports] = await Promise.all([accounts.days.latest(), matches.reports()]);
    res.json({
      ok: true, ...counts(), reports: reports.items.length, moreReports: Boolean(reports.next), days,
    } satisfies AdminOverview & { ok: true });
  }));

  router.get('/admin/reports', handle(async (req, res) => {
    const page = await matches.reports(textOf(req.query.after));
    const ids = [...new Set(page.items.flatMap((r) => [r.by, r.about]))];
    const people = new Map(await Promise.all(ids.map(async (id) => [id, personOf(id, await accounts.get(id))] as const)));
    const view = (r: ReportItem): AdminReport => ({
      id: reportId(r),
      at: Date.parse(r.gsk!),
      by: people.get(r.by)!,
      about: people.get(r.about)!,
      reason: r.reason,
      table: tableKind(r.table),
      said: r.said ?? [],
    });
    res.json({ ok: true, reports: page.items.map(view), next: page.next });
  }));

  router.post('/admin/reports/close', handle(async (req, res) => {
    const key = reportKey(req.body?.id);
    if (!key || !(await matches.closeReport(key))) return fail(res, 'NOT_FOUND');
    res.json({ ok: true });
  }));

  router.get('/admin/players', handle(async (req, res) => {
    const name = cleanText(req.query.name, 40);
    if (!name) return fail(res, 'INVALID');
    const [exact, found] = await Promise.all([accounts.get(name), accounts.find(name)]);
    res.json({ ok: true, players: [...(exact ? [exact] : []), ...found].map(playerView) });
  }));

  router.get('/admin/players/:id', handle(async (req, res) => {
    const id = String(req.params.id);
    const [profile, log] = await Promise.all([
      accounts.get(id),
      db.queryIndex<LogItem>(logOf(id), { reverse: true, limit: 20 }),
    ]);
    if (!profile) return fail(res, 'NOT_FOUND');
    res.json({ ok: true, player: playerView(profile), log: log.items.map(logLine) });
  }));

  router.post('/admin/players/:id', handle(async (req, res) => {
    const id = String(req.params.id);
    const asked = parseAction(req.body);
    if (!asked) return fail(res, 'INVALID');
    const by = playerOf(req)!;
    for (let i = 0; i < 10; i++) {
      const profile = await accounts.get(id);
      if (!profile) return fail(res, 'NOT_FOUND');
      if (isAdmin(profile) && asked.action !== 'rename') return fail(res, 'NOT_ALLOWED');
      const now = Date.now();
      const until = asked.action === 'rename' ? undefined : asked.until;
      const next: Profile = { ...profile };
      if (asked.action === 'rename') Object.assign(next, { displayName: asked.name, nameChosen: true });
      else next[asked.action === 'ban' ? 'bannedUntil' : 'mutedUntil'] = until || undefined;
      const line: LogItem = {
        pk: LOG,
        sk: `${new Date(now).toISOString()}#${randomUUID()}`,
        gpk: logOf(id),
        gsk: new Date(now).toISOString(),
        ttl: inSeconds(now + KEPT_MS),
        at: now,
        by: by.name ?? by.id,
        about: personOf(id, next),
        action: asked.action,
        until,
        oldName: asked.action === 'rename' ? profile.displayName : undefined,
      };
      // Keeps when the player was last here
      const put = { ...seen(next), lastSeenAt: profile.lastSeenAt, ttl: profile.ttl, ...profileKey(id) };
      if (!(await db.write({ put, expect: profile.v! }, { put: line, expect: 'new' }))) continue;
      await live.changed(id);
      res.json({ ok: true, player: playerView(put) });
      return;
    }
    fail(res, 'UNAVAILABLE');
  }));

  router.get('/admin/log', handle(async (req, res) => {
    const page = await db.query<LogItem>(LOG, { reverse: true, limit: 30, after: textOf(req.query.after) });
    res.json({ ok: true, log: page.items.map(logLine), next: page.next });
  }));

  return router;
}
