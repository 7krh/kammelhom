import { Router } from 'express';
import type { AdminGames, LiveGame } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { cleanText } from '../net/parse.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { EndAnswer, GamesAnswer, SayAnswer } from '../rooms/staffActions.js';
import { actorOf, may } from './gate.js';
import type { AdminLog } from './log.js';

/** The tables of all servers, without their cards. */
export function gameRoutes(rooms: RoomManager, log: AdminLog): Router {
  const router = Router();

  router.get('/games', may('games'), handle(async (_req, res) => {
    const { answers, silent } = await rooms.askServers<GamesAnswer>({ what: 'games' });
    // A table that just moved can be on two of them
    const games = new Map<string, LiveGame>(answers.flat().map((g) => [g.id, g]));
    res.json({ ok: true, games: [...games.values()], silent } satisfies AdminGames & { ok: true });
  }));

  router.post('/games/:id/say', may('endGames'), handle(async (req, res) => {
    const text = cleanText(req.body?.text, 200);
    if (!text) return fail(res, 'INVALID');
    const { answers } = await rooms.askServers<SayAnswer>({ what: 'say', roomId: String(req.params.id), text });
    if (!answers.some((a) => a.said)) return fail(res, 'NOT_FOUND');
    await log.add(actorOf(req), { action: 'say', text });
    res.json({ ok: true });
  }));

  router.post('/games/:id/end', may('endGames'), handle(async (req, res) => {
    const by = actorOf(req);
    const { answers, silent } = await rooms.askServers<EndAnswer>({ what: 'end', roomId: String(req.params.id), by: by.id });
    if (answers.some((a) => a.ownMatch)) return fail(res, 'NOT_ALLOWED');
    const kind = answers.find((a) => a.ended)?.ended;
    // It may run on a server that did not answer
    if (!kind) return fail(res, silent > 0 ? 'UNAVAILABLE' : 'NOT_FOUND');
    await log.add(by, { action: 'endGame', text: kind });
    res.json({ ok: true });
  }));

  return router;
}
