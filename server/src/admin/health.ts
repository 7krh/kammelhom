import { Router } from 'express';
import type { AdminHealth } from '@kammelhom/engine';
import { handle } from '../auth/http.js';
import type { Reports } from '../reports/reports.js';
import type { LiveNow, LiveSide } from '../live/liveSide.js';
import { timed } from '../net/timed.js';
import type { Db } from '../store/db.js';
import { ErrorLog } from './errorLog.js';
import { may } from './gate.js';

/** `shared` reads the queues in the memory the game servers share. Without it, their last signs of life tell. */
export function healthRoutes(db: Db, live: LiveSide, reports: Reports, shared?: () => Promise<LiveNow['waiting']>): Router {
  const router = Router();

  router.get('/health', may('health'), handle(async (_req, res) => {
    const [{ answers, silent }, database, waiting, queues] = await Promise.all([
      live.ask<AdminHealth['servers'][number]>({ what: 'health' }),
      timed(() => db.get({ pk: 'SITE', sk: 'SITE' })),
      timed(() => reports.waiting()),
      timed(shared ?? (async () => (await live.now()).waiting)),
    ]);
    res.json({
      ok: true,
      servers: answers,
      silent,
      databaseMs: database?.ms ?? null,
      // Left out where nothing can reach it. Null means it did not answer
      ...(shared && { sharedMs: queues?.ms ?? null }),
      queues: queues?.answer ?? { ranked: 0, quick: 0 },
      waitingProblems: waiting?.answer ?? 0,
    } satisfies AdminHealth & { ok: true });
  }));

  const errors = new ErrorLog(db);
  router.get('/errors', may('health'), handle(async (_req, res) => {
    res.json({ ok: true, errors: await errors.list() });
  }));
  router.post('/errors/:id/done', may('health'), handle(async (req, res) => {
    await errors.forget(String(req.params.id));
    res.json({ ok: true });
  }));

  router.get('/problems', may('health'), handle(async (req, res) => {
    res.json({ ok: true, ...(await reports.list(typeof req.query.after === 'string' ? req.query.after : undefined)) });
  }));

  return router;
}
