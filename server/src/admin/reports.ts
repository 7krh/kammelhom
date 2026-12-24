import { Router, type Request } from 'express';
import {
  UNDO_MS,
  staffCan,
  type AdminReport,
  type AdminReportDetail,
  type EarlierReport,
  type MatchKind,
} from '@kammelhom/engine';
import { seal, unseal } from '../auth/crypto.js';
import { fail, handle } from '../auth/http.js';
import { heldRole, isAbove } from '../auth/staff.js';
import { CLOSED, REPORTS, type Matches } from '../ranked/matches.js';
import type { Changed, DecisionItem, ReportItem } from '../ranked/reported.js';
import { profileKey, seen, type Accounts, type Profile } from '../store/accounts.js';
import type { Db, Key, Write } from '../store/db.js';
import type { LiveSessions } from '../auth/liveSessions.js';
import { actorOf, isFresh, may, type Actor } from './gate.js';
import { personOf, type AdminLog } from './log.js';
import { parseAction, warningsOf, type Failed, type Penalties } from './penalties.js';

const tableKind = (table: string): MatchKind =>
  !table.includes('@') ? 'ranked' : table.startsWith('QUICK-') ? 'quick' : 'friends';

/** Sealed, because the key says who reported. */
export const reportId = ({ pk, sk }: Key): string => seal(JSON.stringify({ pk, sk }));
function reportKey(id: string): Key | null {
  const key = JSON.parse(unseal(id) ?? 'null') as Key | null;
  return key?.pk?.startsWith('REPORT#') ? key : null;
}

/** Nobody judges a report they are part of, or one about staff of their own rank or above. */
export const mayJudge = ({ id, role }: Actor, { by, about }: ReportItem, player: Profile | null): boolean =>
  id !== about && (role === 'owner' || id !== by) && (!player || isAbove(role, player));

export const earlier = (r: ReportItem): EarlierReport => ({ at: Date.parse(r.gsk!), reason: r.reason, action: r.decision?.action });

const CHANGES = ['bannedUntil', 'mutedUntil', 'displayName', 'nameChosen'] as const;
const changedPart = (p: Profile, other: Profile): Partial<Changed> =>
  Object.fromEntries(CHANGES.filter((k) => p[k] !== other[k]).map((k) => [k, p[k] ?? null]));

export function reportRoutes(
  db: Db, accounts: Accounts, matches: Matches, penalties: Penalties, log: AdminLog, live: LiveSessions
): Router {
  const router = Router();
  router.use('/reports', may('reports'));

  async function view(actor: Actor, r: ReportItem, about: Profile | null): Promise<AdminReport> {
    const seesReporter = actor.role !== 'moderator';
    const { decision } = r;
    return {
      id: reportId(r),
      at: Date.parse(r.gsk!),
      about: personOf(r.about, about),
      by: seesReporter ? personOf(r.by, await accounts.get(r.by)) : undefined,
      reason: r.reason,
      table: tableKind(r.table),
      said: r.said ?? [],
      game: staffCan(actor.role, 'pastGames') ? r.game : undefined,
      decision: decision && {
        by: (await accounts.get(decision.by))?.displayName ?? '',
        at: decision.at,
        action: decision.action,
        until: decision.until,
        canUndo: decision.by === actor.id && Date.now() - decision.at < UNDO_MS,
      },
    };
  }

  /** The report, if this person may judge it. */
  async function find(req: Request): Promise<{ report: ReportItem; about: Profile | null } | null> {
    const key = reportKey(String(req.params.id));
    const report = key && (await matches.reportOf(key));
    if (!report) return null;
    const about = await accounts.get(report.about);
    return mayJudge(actorOf(req), report, about) ? { report, about } : null;
  }

  router.get('/reports', handle(async (req, res) => {
    const actor = actorOf(req);
    const after = typeof req.query.after === 'string' ? (unseal(req.query.after) ?? undefined) : undefined;
    const page = await matches.reports(after, req.query.closed === '1');
    const reports = await Promise.all(
      page.items.map(async (r) => {
        const about = await accounts.get(r.about);
        return mayJudge(actor, r, about) ? view(actor, r, about) : null;
      })
    );
    res.json({ ok: true, reports: reports.filter((r) => r !== null), next: page.next && seal(page.next) });
  }));

  router.get('/reports/:id', handle(async (req, res) => {
    const found = await find(req);
    if (!found) return fail(res, 'NOT_FOUND');
    const { report, about } = found;
    const actor = actorOf(req);
    const [shown, others, lines] = await Promise.all([
      view(actor, report, about),
      matches.reportsAbout(report.about),
      log.about(report.about),
    ]);
    const { methods = [], stats = { played: 0, wins: 0, losses: 0 }, createdAt = 0, bannedUntil, mutedUntil } = about ?? {};
    const warnings = about ? warningsOf(about) : [];
    const detail: AdminReportDetail = {
      ...shown,
      player: { guest: methods.length === 0, role: about ? heldRole(about) : undefined, stats, createdAt, bannedUntil, mutedUntil, warnings },
      earlier: others.filter((r) => r.pk !== report.pk || r.sk !== report.sk).map(earlier),
      log: lines,
    };
    res.json({ ok: true, report: detail });
  }));

  const decided = (report: ReportItem, decision: DecisionItem): Write => ({
    put: { ...report, gpk: CLOSED, decision } as ReportItem,
    expect: report.v!,
  });

  router.post('/reports/:id/decide', handle(async (req, res) => {
    const found = await find(req);
    if (!found) return fail(res, 'NOT_FOUND');
    const { report } = found;
    if (report.gpk !== REPORTS) return fail(res, 'ALREADY_DONE');
    const actor = actorOf(req);
    const decision = { by: actor.id, at: Date.now() };
    if (req.body?.action === 'nothing') {
      const line = log.line(actor, { action: 'nothing', about: report.about, report: reportId(report) });
      if (!(await db.write(decided(report, { ...decision, action: 'nothing' }), { put: line, expect: 'new' }))) return fail(res, 'ALREADY_DONE');
    } else {
      const asked = parseAction(req.body);
      if (!asked || (asked.action !== 'ban' && asked.action !== 'mute' && asked.action !== 'rename' && asked.action !== 'warn')) return fail(res, 'INVALID');
      if ('until' in asked && asked.until <= Date.now()) return fail(res, 'INVALID');
      const { action } = asked;
      const failed = await penalties.act(actor, report.about, asked, {
        isFresh: isFresh(req),
        report: reportId(report),
        neverShorter: true,
        also: async (before, after): Promise<Write[] | Failed> => {
          const now = await matches.reportOf(report);
          if (now?.gpk !== REPORTS) return { code: 'ALREADY_DONE' };
          return [decided(now, {
            ...decision,
            // The same moment, so taking it back finds the warning
            at: (action === 'warn' && after.warnings?.at(-1)) || decision.at,
            action,
            until: action === 'ban' ? after.bannedUntil : action === 'mute' ? after.mutedUntil : undefined,
            before: changedPart(before, after),
            after: changedPart(after, before),
          })];
        },
      });
      if (failed) return fail(res, failed.code, failed.retryAt);
    }
    res.json({ ok: true, report: await view(actor, (await matches.reportOf(report))!, await accounts.get(report.about)) });
  }));

  router.post('/reports/:id/undo', handle(async (req, res) => {
    const actor = actorOf(req);
    for (let i = 0; i < 10; i++) {
      const found = await find(req);
      if (!found) return fail(res, 'NOT_FOUND');
      const { report, about } = found;
      const { decision, ...open } = report;
      if (!decision || decision.by !== actor.id || Date.now() - decision.at >= UNDO_MS) return fail(res, 'NOT_ALLOWED');
      const { before = {}, after = {} } = decision;
      const back = about && { ...about };
      for (const k of CHANGES) {
        // Leaves alone what somebody changed since
        if (back && k in after && (back[k] ?? null) === after[k]) Object.assign(back, { [k]: before[k] ?? undefined });
      }
      if (back && decision.action === 'warn') back.warnings = back.warnings?.filter((at) => at !== decision.at);
      if (back?.told?.kind === decision.action) back.told = undefined;
      const isDone = await db.write(
        { put: { ...open, gpk: REPORTS } as ReportItem, expect: report.v! },
        { put: log.line(actor, { action: 'undo', about: report.about, report: reportId(report) }), expect: 'new' },
        ...(back ? [{ put: { ...seen(back), lastSeenAt: about!.lastSeenAt, ttl: about!.ttl, ...profileKey(report.about) } as Profile, expect: about!.v! }] : [])
      );
      if (!isDone) continue;
      await live.changed(report.about);
      return void res.json({ ok: true, report: await view(actor, (await matches.reportOf(report))!, back) });
    }
    fail(res, 'UNAVAILABLE');
  }));

  return router;
}
