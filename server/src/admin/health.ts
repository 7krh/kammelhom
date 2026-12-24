import { Router } from 'express';
import type { AdminHealth } from '@kammelhom/engine';
import { handle } from '../auth/http.js';
import type { Reports } from '../reports/reports.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import { ErrorLog } from './errorLog.js';
import { may } from './gate.js';

const TIMEOUT_MS = 2000;

/** The answer and how long it took, or null if there was none in time. */
async function timed<T>(ask: () => Promise<T>): Promise<{ ms: number; answer: T } | null> {
  const start = performance.now();
  let timer: NodeJS.Timeout;
  const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), TIMEOUT_MS)));
  const answer = ask().then((a) => ({ ms: Math.round(performance.now() - start), answer: a }), () => null);
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

export function healthRoutes(rooms: RoomManager, reports: Reports): Router {
  const router = Router();

  router.get('/health', may('health'), handle(async (_req, res) => {
    const [{ answers, silent }, database, waiting, shared] = await Promise.all([
      rooms.askServers<AdminHealth['servers'][number]>({ what: 'health' }),
      timed(() => rooms.db.get({ pk: 'SITE', sk: 'SITE' })),
      timed(() => reports.waiting()),
      timed(() => Promise.all([rooms.ranked.queueSize(), rooms.quick.size()])),
    ]);
    const [ranked, quick] = shared?.answer ?? [0, 0];
    res.json({
      ok: true,
      servers: answers,
      silent,
      databaseMs: database?.ms ?? null,
      sharedMs: shared?.ms ?? null,
      queues: { ranked, quick },
      waitingProblems: waiting?.answer ?? 0,
    } satisfies AdminHealth & { ok: true });
  }));

  const errors = new ErrorLog(rooms.db);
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
