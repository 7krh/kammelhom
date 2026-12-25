import { Router } from 'express';
import { faceOf, rankAt, type BoardRow } from '@kammelhom/engine';
import { fail, handle, playerOf } from '../auth/http.js';
import { limitByAddress } from '../net/rateLimit.js';
import type { Accounts } from '../store/accounts.js';
import { computerOf, isComputer } from './computers.js';
import type { BoardLine } from './matches.js';
import type { RankedInfo } from './info.js';

const PAGE = 50;
/** The leaderboard shows this many. Everyone else still sees their own place. */
const LISTED = 100;

const numberIn = (text: unknown): number | null => (typeof text === 'string' && /^\d{1,6}$/.test(text) ? Number(text) : null);

/** Mount under /api, after the session check. */
export function createRankedRouter(ranked: RankedInfo, accounts: Accounts): Router {
  const router = Router();
  const { seasons, matches } = ranked;
  router.use('/ranked', limitByAddress('ranked'));

  router.get(
    '/ranked',
    handle(async (req, res) => {
      res.json({ ok: true, ...(await ranked.overview(playerOf(req)?.id ?? null)) });
    })
  );

  router.get(
    '/ranked/seasons',
    handle(async (_req, res) => {
      res.json({ ok: true, seasons: await seasons.list() });
    })
  );

  router.get(
    '/ranked/board',
    handle(async (req, res) => {
      const wanted = numberIn(req.query.season);
      const season =
        req.query.season === undefined
          ? await seasons.current()
          : (await seasons.list()).find((s) => s.id === wanted);
      if (!season) return fail(res, 'NOT_FOUND');
      const all = await matches.board(season);
      const from = numberIn(req.query.after) ?? 0;
      const me = playerOf(req)?.id;
      // Equal points share a place, but people stand above computer players
      const placeOf = (r: BoardLine) =>
        all.findIndex((other) => other.points === r.points && isComputer(other.userId) === isComputer(r.userId)) + 1;
      const rows = await Promise.all(
        all.slice(from, Math.min(from + PAGE, LISTED)).map(async (r): Promise<BoardRow> => {
          const computer = computerOf(r.userId);
          const account = computer ? null : await accounts.get(r.userId);
          return {
            place: placeOf(r),
            name: computer?.name ?? account?.displayName ?? '',
            avatarUrl: computer ? faceOf(computer) : account?.avatarUrl,
            level: computer?.level,
            points: r.points,
            games: r.games,
            wins: r.wins,
            rank: rankAt(r.points),
            me: r.userId === me,
          };
        })
      );
      const next = from + PAGE < Math.min(all.length, LISTED) ? String(from + PAGE) : undefined;
      res.json({ ok: true, season, rows, next });
    })
  );

  router.get(
    '/ranked/history',
    handle(async (req, res) => {
      const player = playerOf(req);
      if (!player) return fail(res, 'SIGN_IN_REQUIRED');
      const after = typeof req.query.after === 'string' ? req.query.after : undefined;
      const page = await matches.history(player.id, after);
      res.json({ ok: true, matches: page.items, next: page.next });
    })
  );

  return router;
}
