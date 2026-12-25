import { Router, type Response } from 'express';
import type { AdminGames, LiveGame, WatchedGame } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { isAbove } from '../auth/staff.js';
import { cleanText } from '../net/parse.js';
import type { LiveSide } from '../live/liveSide.js';
import { gamesFor, mayWatch, mergeGames, Visits } from '../live/staffPass.js';
import type { EndAnswer, GamesAnswer, SayAnswer, WatchAnswer } from '../rooms/staffActions.js';
import type { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { actorOf, may, type Actor } from './gate.js';
import type { AdminLog } from './log.js';
import type { Penalties } from './penalties.js';

/** The tables of all servers, without their cards. */
export function gameRoutes(db: Db, accounts: Accounts, live: LiveSide, penalties: Penalties, log: AdminLog): Router {
  const router = Router();
  const visits = new Visits(db, log);

  async function games(): Promise<{ games: LiveGame[]; silent: number }> {
    const { answers, silent } = await live.ask<GamesAnswer>({ what: 'games' });
    return { games: mergeGames(answers), silent };
  }

  router.get('/games', may('games'), handle(async (req, res) => {
    const { games: all, silent } = await games();
    res.json({ ok: true, games: gamesFor(actorOf(req).role, all), silent } satisfies AdminGames & { ok: true });
  }));

  router.get('/games/:id/watch', may('watch'), handle(async (req, res) => {
    const by = actorOf(req);
    const { answers, silent } = await live.ask<WatchAnswer>({ what: 'watch', roomId: String(req.params.id) });
    const found = answers.find((a) => a !== 'none');
    if (!found) return fail(res, silent > 0 ? 'UNAVAILABLE' : 'NOT_FOUND');
    if (!mayWatch(by.role, found.game)) return fail(res, 'NOT_ALLOWED');
    visits.note(by, found.game);
    res.json({ ok: true, ...found } satisfies WatchedGame & { ok: true });
  }));

  /** The table, if this person may act on it. Otherwise the answer was sent. */
  async function table(res: Response, id: string, by: Actor): Promise<LiveGame | null> {
    const { games: all, silent } = await games();
    const game = all.find((g) => g.id === id);
    const limited = game && (await penalties.limited(by));
    if (!game) fail(res, silent > 0 ? 'UNAVAILABLE' : 'NOT_FOUND');
    else if (limited) fail(res, limited.code, limited.retryAt);
    else return game;
    return null;
  }

  router.post('/games/:id/say', may('endGames'), handle(async (req, res) => {
    const text = cleanText(req.body?.text, 200);
    if (!text) return fail(res, 'INVALID');
    const game = await table(res, String(req.params.id), actorOf(req));
    if (!game) return;
    const { answers, silent } = await live.ask<SayAnswer>({ what: 'say', roomId: game.id, text });
    const said = answers.some((a) => a.said);
    if (!said && silent === 0) return fail(res, 'NOT_FOUND');
    // Written down all the same: whoever did not answer may still do it
    await log.add(actorOf(req), { action: 'say', text, game: game.record });
    if (!said) return fail(res, 'UNAVAILABLE');
    res.json({ ok: true });
  }));

  router.post('/games/:id/end', may('endGames'), handle(async (req, res) => {
    const by = actorOf(req);
    const game = await table(res, String(req.params.id), by);
    if (!game) return;
    // A stuck game helps nobody, whoever plays in it
    const people = game.stuck ? [] : await Promise.all(game.people.filter((p) => p.id !== by.id).map((p) => accounts.get(p.id)));
    if (by.role !== 'owner' && people.some((p) => p && !isAbove(by.role, p))) return fail(res, 'NOT_ALLOWED');
    const { answers, silent } = await live.ask<EndAnswer>({ what: 'end', roomId: game.id, by: by.id });
    if (answers.some((a) => a.ownMatch)) return fail(res, 'NOT_ALLOWED');
    const kind = answers.find((a) => a.ended)?.ended;
    if (!kind && silent === 0) return fail(res, 'NOT_FOUND');
    // It may run on a server that did not answer, and still end
    await log.add(by, { action: 'endGame', text: kind ?? game.kind, game: game.record });
    if (!kind) return fail(res, 'UNAVAILABLE');
    res.json({ ok: true });
  }));

  return router;
}
