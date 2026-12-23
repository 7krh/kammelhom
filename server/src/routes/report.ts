import { addressOf } from '../net/address.js';
import { Router } from 'express';
import { fail, handle, playerOf } from '../auth/http.js';
import { parseReport, type Reports } from '../reports/reports.js';
import type { Db } from '../store/db.js';
import { overLimit } from '../store/limits.js';

const HOUR_MS = 3_600_000;

/** Problems with the game. Reports about other players are something else and never go to GitHub. */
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
    await reports.add(report);
    res.json({ ok: true });
  }));
  return router;
}
