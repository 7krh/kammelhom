import { Router } from 'express';
import { staffCan, type AdminPerson, type SavedReplay, type FinishedGame, type FinishedGameDetail, type FinishedGames as Found, type MatchKind } from '@kammelhom/engine';
import { fail, handle, sendLarge } from '../auth/http.js';
import type { FinishedGames, GameItem } from '../games/finished.js';
import type { Matches } from '../ranked/matches.js';
import type { Accounts, Profile } from '../store/accounts.js';
import type { Write } from '../store/db.js';
import { actorOf, isFresh, may, type Actor } from './gate.js';
import { personOf, type AdminLog } from './log.js';
import { mayJudge, reportId } from './reports.js';

const KINDS: readonly MatchKind[] = ['quick', 'ranked', 'league', 'friends'];
/** Reports come during a game or while its players still sit at the table. */
const REPORTED_AFTER_MS = 30 * 60_000;
const textOf = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= 400 ? v : undefined);

/** Nobody takes back a match they played in. */
const mayUndo = ({ id, role }: Actor, { people }: GameItem) => staffCan(role, 'ranks') && !people.some((p) => p.id === id);

/** Finished games: who played with whom, and how it went. */
export function pastGameRoutes(accounts: Accounts, finished: FinishedGames, matches: Matches, log: AdminLog): Router {
  const router = Router();
  router.use('/past-games', may('pastGames'));

  /** Looks up each name once. */
  function names() {
    const known = new Map<string, Promise<Profile | null>>();
    const profile = (id: string) => known.get(id) ?? known.set(id, accounts.get(id)).get(id)!;
    return { profile, person: async (id: string): Promise<AdminPerson> => personOf(id, await profile(id)) };
  }

  type Row = Awaited<ReturnType<FinishedGames['find']>>['items'][number];
  const view = async (g: Row, person: (id: string) => Promise<AdminPerson>): Promise<FinishedGame> => ({
    id: g.id,
    kind: g.kind,
    private: g.private,
    people: await Promise.all(g.people.map(async ({ id, seat, left }) => ({ ...(await person(id)), seat, left }))),
    computers: g.computers,
    score: g.score,
    winner: g.winner,
    startedAt: g.startedAt,
    endedAt: g.endedAt,
  });

  router.get('/past-games', handle(async (req, res) => {
    const { player, day, kind, after } = req.query;
    if (day !== undefined && !(typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && Date.parse(day))) return fail(res, 'INVALID');
    const page = await finished.find({
      player: textOf(player),
      with: textOf(req.query.with),
      day: day as string | undefined,
      kind: KINDS.find((k) => k === kind),
      after: textOf(after),
    });
    const { person } = names();
    const games = await Promise.all(page.items.map((g) => view(g, person)));
    res.json({ ok: true, games, next: page.next } satisfies Found & { ok: true });
  }));

  router.get('/past-games/:id', handle(async (req, res) => {
    const found = await finished.get(String(req.params.id));
    if (!found) return fail(res, 'NOT_FOUND');
    const { profile, person } = names();
    const [reports, match] = await Promise.all([matches.reportsAt(found.table), found.matchId ? matches.get(found.matchId) : null]);
    const ofThis = reports.filter((r) => {
      const at = Date.parse(r.gsk!);
      return r.game ? r.game === found.id : at >= found.startedAt && at < found.endedAt + REPORTED_AFTER_MS;
    });
    const shown = await Promise.all(
      ofThis.map(async (r) => {
        if (!mayJudge(actorOf(req), r, await profile(r.about))) return null;
        return { id: reportId(r), at: Date.parse(r.gsk!), about: await person(r.about), reason: r.reason, action: r.decision?.action };
      })
    );
    const changes = match?.players.flatMap(({ userId, change }) =>
      change && found.people.some((p) => p.id === userId) ? [[userId, [change.pointsBefore, change.pointsAfter]] as const] : []
    );
    const game: FinishedGameDetail = {
      ...(await view(found, person)),
      target: found.target,
      rounds: found.rounds,
      points: changes?.length ? (Object.fromEntries(changes) as FinishedGameDetail['points']) : undefined,
      undone: match?.undoneAt !== undefined || undefined,
      canUndo: mayUndo(actorOf(req), found) && match !== null && (await matches.canUndo(match)),
      reports: shown.filter((r) => r !== null),
    };
    res.json({ ok: true, game });
  }));

  router.get('/past-games/:id/replay', handle(async (req, res) => {
    const face = async (id: string) => {
      const { name, avatarUrl } = personOf(id, await accounts.get(id));
      return { name, avatarUrl };
    };
    sendLarge(req, res, { ok: true, ...(await finished.replay(String(req.params.id), face)) } satisfies SavedReplay & { ok: true });
  }));

  router.post('/past-games/:id/undo', may('ranks'), handle(async (req, res) => {
    const found = await finished.get(String(req.params.id));
    if (!found?.matchId) return fail(res, 'NOT_FOUND');
    const actor = actorOf(req);
    if (!mayUndo(actor, found)) return fail(res, 'NOT_ALLOWED');
    if (!isFresh(req)) return fail(res, 'FRESH_SIGN_IN');
    const line = (): Write[] => [{ put: log.line(actor, { action: 'undoMatch', game: found.id }), expect: 'new' }];
    if (!(await matches.undo(found.matchId, line))) return fail(res, 'ALREADY_DONE');
    res.json({ ok: true });
  }));

  return router;
}
