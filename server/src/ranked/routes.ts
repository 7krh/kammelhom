import { Router, type Request, type Response } from 'express';
import { faceOf, rankAt, type BoardRow, type NewSeason } from '@kammelhom/engine';
import { fail, handle, playerOf } from '../auth/http.js';
import { cleanText } from '../net/parse.js';
import { limitByAddress } from '../net/rateLimit.js';
import type { Accounts } from '../store/accounts.js';
import { computerOf, isComputer } from './computers.js';
import type { BoardLine } from './matches.js';
import type { Ranked } from './ranked.js';

const PAGE = 50;
/** The leaderboard shows this many. Everyone else still sees their own place. */
const LISTED = 100;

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

const numberIn = (text: unknown): number | null => (typeof text === 'string' && /^\d{1,6}$/.test(text) ? Number(text) : null);

/** Mount under /api, after the session check. */
export function createRankedRouter(ranked: Ranked, accounts: Accounts): Router {
  const router = Router();
  const { seasons, matches } = ranked;
  router.use('/ranked', limitByAddress());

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

  // --- Admins ---

  const adminOnly = (run: (req: Request, res: Response) => Promise<void>) =>
    handle(async (req, res) => {
      if (playerOf(req)?.admin) await run(req, res);
      else fail(res, 'NOT_ALLOWED');
    });

  router.post(
    '/admin/seasons',
    adminOnly(async (req, res) => {
      const { name, startsAt, endsAt, test = false } = parseSeason(req.body) ?? {};
      if (!name || startsAt === undefined || endsAt === undefined) return fail(res, 'INVALID');
      const made = await seasons.create({ name, startsAt, endsAt, test });
      if (made.ok) res.json(made);
      else fail(res, made.code);
    })
  );

  router.patch(
    '/admin/seasons/:id',
    adminOnly(async (req, res) => {
      const id = numberIn(req.params.id);
      const patch = parseSeason(req.body);
      if (id === null || !patch) return fail(res, 'INVALID');
      const changed = await seasons.change(id, patch);
      if (changed.ok) res.json(changed);
      else fail(res, changed.code);
    })
  );

  return router;
}
