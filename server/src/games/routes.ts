import { Router } from 'express';
import type { MyGame, MyGameDetail, MyGames } from '@kammelhom/engine';
import { personOf } from '../admin/log.js';
import { fail, handle, sendLarge, sessionOf } from '../auth/http.js';
import { limitByAddress } from '../net/rateLimit.js';
import type { Accounts } from '../store/accounts.js';
import type { FinishedGames } from './finished.js';

type Row = Awaited<ReturnType<FinishedGames['find']>>['items'][number];

/** The player's own finished games. Mount under /api, after the session check. */
export function createGamesRouter(games: FinishedGames, accounts: Accounts): Router {
  const router = Router();
  router.use('/me/games', limitByAddress('games'));

  /** Names and pictures only: nobody gets the account id of another player. */
  const faceOf = async (id: string) => {
    const { name, avatarUrl } = personOf(id, await accounts.get(id));
    return { name, avatarUrl };
  };
  const view = async (g: Row, me: string): Promise<MyGame> => ({
    id: g.id,
    kind: g.kind,
    seat: g.people.find((p) => p.id === me)!.seat,
    people: await Promise.all(g.people.map(async ({ id, seat, left }) => ({ seat, ...(await faceOf(id)), left }))),
    score: g.score,
    winner: g.winner,
    endedAt: g.endedAt,
  });

  router.get('/me/games', handle(async (req, res) => {
    const me = sessionOf(req)?.user.id;
    if (!me) return fail(res, 'SIGN_IN_REQUIRED');
    const after = typeof req.query.after === 'string' && req.query.after.length <= 400 ? req.query.after : undefined;
    const page = await games.find({ player: me, after });
    res.json({ ok: true, games: await Promise.all(page.items.map((g) => view(g, me))), next: page.next } satisfies MyGames & { ok: true });
  }));

  router.get('/me/games/:id', handle(async (req, res) => {
    const me = sessionOf(req)?.user.id;
    if (!me) return fail(res, 'SIGN_IN_REQUIRED');
    const id = String(req.params.id);
    const game = await games.get(id);
    if (!game?.people.some((p) => p.id === me)) return fail(res, 'NOT_FOUND');
    sendLarge(req, res, { ok: true, ...(await view(game, me)), ...(await games.replay(id, faceOf)) } satisfies MyGameDetail & { ok: true });
  }));

  return router;
}
