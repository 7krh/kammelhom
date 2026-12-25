import { addressOf } from '../net/address.js';
import { Router } from 'express';
import { fail, handle, playerOf } from '../auth/http.js';
import { parseReport, type Reports } from '../reports/reports.js';
import { parseTicket } from '../support/tickets.js';
import { startTicket } from './support.js';
import type { Db } from '../store/db.js';
import { overLimit } from '../store/limits.js';

const HOUR_MS = 3_600_000;

/** Crashes of the page, for GitHub. What players write to the team is in support.ts. */
export function createReportRouter(db: Db, reports: Reports): Router {
  const router = Router();
  router.post('/report', handle(async (req, res) => {
    const report = parseReport(req.body);
    if (!report) return fail(res, 'INVALID');
    const player = playerOf(req);
    const retryAt =
      (await overLimit(db, 'report-address', addressOf(req), 20, HOUR_MS)) ??
      (player ? await overLimit(db, 'report', player.id, 6, HOUR_MS) : null);
    if (retryAt) return fail(res, 'LIMIT', retryAt);
    const ticket = report.kind === 'crash' ? null : parseTicket(req.body);
    // Pages that were opened before there was support send problems and ideas here too
    if (ticket) {
      const started = player ? await startTicket(db, req, player, ticket) : { code: 'SIGN_IN_REQUIRED' as const };
      if ('code' in started) return fail(res, started.code);
    } else await reports.add(report);
    res.json({ ok: true });
  }));
  return router;
}
