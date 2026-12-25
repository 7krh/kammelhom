import { Router, type Request, type Response } from 'express';
import type { OnlineError } from '@kammelhom/engine';
import { createLimit } from '../net/rateLimit.js';
import type { Answer, Leagues, Player } from './leagues.js';

export interface LeagueUser extends Player {
  guest: boolean;
}

const HTTP_STATUS: Partial<Record<OnlineError, number>> = {
  SIGN_IN_REQUIRED: 401,
  NOT_ALLOWED: 403,
  NOT_FOUND: 404,
  FULL: 409,
  ENDED: 409,
  LIMIT: 409,
  UNAVAILABLE: 503,
};

/** Mount under /api. `userOf` gives the signed-in player. */
export function createLeagueRouter(leagues: Leagues, userOf: (req: Request) => LeagueUser | null | undefined): Router {
  const router = Router();
  const requests = createLimit('leagues', 60, 2);
  // 31^8 codes and one try every 20 seconds: guessing leads nowhere
  const joins = createLimit('league-codes', 10, 1 / 20);

  const answer =
    (action: (user: LeagueUser, req: Request) => Promise<Answer>, take = requests) =>
    async (req: Request, res: Response): Promise<void> => {
      const user = userOf(req);
      if (!user || user.guest) {
        res.status(401).json({ ok: false, code: 'SIGN_IN_REQUIRED' });
        return;
      }
      try {
        if (!(await take(user.id))) {
          res.status(429).json({ ok: false, code: 'LIMIT' });
          return;
        }
        const result = await action(user, req);
        res.status(result.ok ? 200 : (HTTP_STATUS[result.code] ?? 400)).json(result);
      } catch (err) {
        console.error('[leagues] request failed:', err);
        res.status(503).json({ ok: false, code: 'UNAVAILABLE' });
      }
    };

  router.get('/leagues', answer((user) => leagues.list(user.id)));
  router.post('/leagues', answer((user, req) => leagues.create(user, req.body)));
  router.post('/leagues/join', answer((user, req) => leagues.join(user, req.body?.code), joins));
  router.get('/leagues/:id', answer((user, req) => leagues.get(user.id, req.params.id)));
  router.patch('/leagues/:id', answer((user, req) => leagues.change(user.id, req.params.id, req.body)));
  router.delete('/leagues/:id', answer((user, req) => leagues.delete(user.id, req.params.id)));
  router.post('/leagues/:id/leave', answer((user, req) => leagues.leave(user.id, req.params.id)));
  router.delete(
    '/leagues/:id/members/:memberId',
    answer((user, req) => leagues.removeMember(user.id, req.params.id, String(req.params.memberId)))
  );
  return router;
}
