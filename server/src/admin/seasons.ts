import { Router } from 'express';
import type { NewSeason } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { cleanText } from '../net/parse.js';
import type { Seasons } from '../ranked/seasons.js';
import { actorOf, fresh, may } from './gate.js';
import type { AdminLog } from './log.js';

/** Only the fields that are there and valid, or null if one is not. */
function parseSeason(body: unknown): Partial<NewSeason> | null {
  if (typeof body !== 'object' || body === null) return null;
  const { name, startsAt, endsAt, test } = body as Record<string, unknown>;
  const out: Partial<NewSeason> = {};
  if (name !== undefined) out.name = cleanText(name, 40);
  if (startsAt !== undefined) out.startsAt = startsAt as number;
  if (endsAt !== undefined) out.endsAt = endsAt as number;
  if (test !== undefined) out.test = test as boolean;
  const isTime = (v: number | undefined) => v === undefined || Number.isSafeInteger(v);
  const isValid = out.name !== '' && isTime(out.startsAt) && isTime(out.endsAt) && (test === undefined || typeof test === 'boolean');
  return isValid ? out : null;
}

export function seasonRoutes(seasons: Seasons, log: AdminLog): Router {
  const router = Router();
  router.use('/seasons', may('seasons'));

  router.get('/seasons', handle(async (_req, res) => {
    res.json({ ok: true, seasons: await seasons.list() });
  }));

  router.post('/seasons', fresh, handle(async (req, res) => {
    const { name, startsAt, endsAt, test = false } = parseSeason(req.body) ?? {};
    if (!name || startsAt === undefined || endsAt === undefined) return fail(res, 'INVALID');
    const made = await seasons.create({ name, startsAt, endsAt, test });
    if (!made.ok) return fail(res, made.code);
    await log.add(actorOf(req), { action: 'season', text: name });
    res.json(made);
  }));

  router.patch('/seasons/:id', fresh, handle(async (req, res) => {
    const id = /^\d{1,6}$/.test(String(req.params.id)) ? Number(req.params.id) : null;
    const patch = parseSeason(req.body);
    if (id === null || !patch) return fail(res, 'INVALID');
    const changed = await seasons.change(id, patch);
    if (!changed.ok) return fail(res, changed.code);
    await log.add(actorOf(req), { action: 'season', text: changed.season.name });
    res.json(changed);
  }));

  return router;
}
