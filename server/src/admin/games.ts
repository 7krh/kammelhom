import { Router, type Response } from 'express';
import type { AdminGames, LiveGame, WatchedGame } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { isAbove } from '../auth/staff.js';
import { cleanText } from '../net/parse.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { EndAnswer, GamesAnswer, SayAnswer, WatchAnswer } from '../rooms/staffActions.js';
import type { Accounts } from '../store/accounts.js';
import { actorOf, may, type Actor } from './gate.js';
import type { AdminLog } from './log.js';
import type { Penalties } from './penalties.js';

/** Watching asks again every second: that is one visit, not hundreds. */
const VISIT_MS = 10 * 60_000;

/** A private table of friends, unlike ranked and quick play. Its code lets people in. */
const isPersonal = (g: LiveGame): boolean => g.private && g.kind !== 'ranked' && g.kind !== 'quick';

/** The tables of all servers, without their cards. */
export function gameRoutes(accounts: Accounts, rooms: RoomManager, penalties: Penalties, log: AdminLog): Router {
  const router = Router();
  const visits = new Map<string, number>();

  async function games(): Promise<{ games: LiveGame[]; silent: number }> {
    const { answers, silent } = await rooms.askServers<GamesAnswer>({ what: 'games' });
    // A table that just moved can be on two of them
    return { games: [...new Map(answers.flat().map((g) => [g.id, g])).values()], silent };
  }

  router.get('/games', may('games'), handle(async (req, res) => {
    const { games: all, silent } = await games();
    const isModerator = actorOf(req).role === 'moderator';
    const shown = all.map((g) => (isModerator && isPersonal(g) ? { ...g, id: '' } : g));
    res.json({ ok: true, games: shown, silent } satisfies AdminGames & { ok: true });
  }));

  function noteVisit(by: Actor, { id, record, kind }: LiveGame): void {
    const now = Date.now();
    for (const [key, at] of visits) if (now - at > VISIT_MS) visits.delete(key);
    const key = `${by.id} ${record ?? id}`;
    if (visits.has(key)) return;
    visits.set(key, now);
    void log.add(by, { action: 'watch', text: kind, game: record }).catch((err: Error) => console.error('[admin]', err.message));
  }

  router.get('/games/:id/watch', may('watch'), handle(async (req, res) => {
    const by = actorOf(req);
    const { answers, silent } = await rooms.askServers<WatchAnswer>({ what: 'watch', roomId: String(req.params.id), by: by.id });
    const found = answers.find((a) => a !== 'none');
    if (!found) return fail(res, silent > 0 ? 'UNAVAILABLE' : 'NOT_FOUND');
    if ('ownMatch' in found || (by.role === 'moderator' && isPersonal(found.game))) return fail(res, 'NOT_ALLOWED');
    noteVisit(by, found.game);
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
    const { answers } = await rooms.askServers<SayAnswer>({ what: 'say', roomId: game.id, text });
    if (!answers.some((a) => a.said)) return fail(res, 'NOT_FOUND');
    await log.add(actorOf(req), { action: 'say', text, game: game.record });
    res.json({ ok: true });
  }));

  router.post('/games/:id/end', may('endGames'), handle(async (req, res) => {
    const by = actorOf(req);
    const game = await table(res, String(req.params.id), by);
    if (!game) return;
    // A stuck game helps nobody, whoever plays in it
    const people = game.stuck ? [] : await Promise.all(game.people.filter((p) => p.id !== by.id).map((p) => accounts.get(p.id)));
    if (by.role !== 'owner' && people.some((p) => p && !isAbove(by.role, p))) return fail(res, 'NOT_ALLOWED');
    const { answers, silent } = await rooms.askServers<EndAnswer>({ what: 'end', roomId: game.id, by: by.id });
    if (answers.some((a) => a.ownMatch)) return fail(res, 'NOT_ALLOWED');
    const kind = answers.find((a) => a.ended)?.ended;
    // It may run on a server that did not answer
    if (!kind) return fail(res, silent > 0 ? 'UNAVAILABLE' : 'NOT_FOUND');
    await log.add(by, { action: 'endGame', text: kind, game: game.record });
    res.json({ ok: true });
  }));

  return router;
}
