import { Router } from 'express';
import { MANY_PLAYERS, staffCan, type AdminNetworks, type OddPairs, type AdminPlayer, type AdminPlayerMore, type AdminPlayers, type ManyDone } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { heldRole, isAbove } from '../auth/staff.js';
import { cleanText } from '../net/parse.js';
import type { LiveSide } from '../live/liveSide.js';
import type { FinishedGames } from '../games/finished.js';
import type { Leagues } from '../leagues/leagues.js';
import type { Matches } from '../ranked/matches.js';
import type { Networks } from '../net/networks.js';
import type { Accounts, Profile } from '../store/accounts.js';
import { Directory } from './directory.js';
import { actorOf, isFresh, may } from './gate.js';
import { personOf, type AdminLog } from './log.js';
import { placementsLeft, pointsAt } from '../ranked/points.js';
import { parseAction, warningsOf, type Penalties } from './penalties.js';
import { earlier } from './reports.js';

export const playerView = (p: Profile): AdminPlayer => ({
  ...personOf(p.userId, p),
  guest: p.methods.length === 0,
  role: heldRole(p),
  methods: p.methods.map((m) => m.method),
  stats: p.stats,
  createdAt: p.createdAt,
  lastSeenAt: p.lastSeenAt,
  bannedUntil: p.bannedUntil,
  mutedUntil: p.mutedUntil,
  pictureHidden: p.pictureHidden,
  warnings: warningsOf(p).length > 0 ? warningsOf(p) : undefined,
  followed: p.followed,
});

const FOR_MANY = ['ban', 'mute', 'rankedBan', 'warn', 'tell', 'follow', 'unfollow'];
/** Who they play with is read from this many of their last games. */
const LAST_GAMES = 150;
const FRIENDS = 8;

export function playerRoutes(
  accounts: Accounts, matches: Matches, penalties: Penalties, log: AdminLog, live: LiveSide, networks: Networks,
  games: FinishedGames, leagues: Leagues
): Router {
  const router = Router();
  const directory = new Directory(accounts, live);
  router.use('/players', may('players'));
  const person = async (id: string) => personOf(id, await accounts.get(id));

  async function full(id: string): Promise<AdminPlayer | null> {
    const [profile, online] = await Promise.all([accounts.get(id), directory.online()]);
    return profile && { ...playerView(profile), ...online.get(id), rankedBannedUntil: (await matches.standing(id)).bannedUntil || undefined };
  }

  router.get('/players', handle(async (req, res) => {
    const { show, sort, after } = req.query;
    const page = await directory.page({ show, sort, name: cleanText(req.query.name, 40), from: Number(after) || 0 });
    res.json({ ok: true, ...page } satisfies AdminPlayers & { ok: true });
  }));

  router.get('/players/:id', handle(async (req, res) => {
    const id = String(req.params.id);
    const { role } = actorOf(req);
    const profile = await accounts.get(id);
    if (!profile) return fail(res, 'NOT_FOUND');
    // What is written about somebody is only for people above them
    const seesAll = role === 'owner' || isAbove(role, profile);
    const [player, lines, reports] = await Promise.all([full(id), seesAll ? log.about(id) : [], seesAll ? matches.reportsAbout(id) : []]);
    res.json({ ok: true, player, log: lines, reports: reports.map(earlier) });
  }));

  router.get('/players/:id/more', handle(async (req, res) => {
    const id = String(req.params.id);
    const now = Date.now();
    const season = await matches.seasons.current(now);
    const [rated, { leagues: joined }] = await Promise.all([season && matches.rating(id, season.id), leagues.list(id)]);
    const met = new Map<string, { together: number; against: number }>();
    let after: string | undefined;
    for (let read = 0; read < LAST_GAMES; ) {
      const page = await games.find({ player: id, after });
      for (const { people } of page.items) {
        const seat = people.find((p) => p.id === id)?.seat ?? 0;
        for (const p of people.filter((o) => o.id !== id)) {
          const known = met.get(p.id) ?? { together: 0, against: 0 };
          known[p.seat % 2 === seat % 2 ? 'together' : 'against']++;
          met.set(p.id, known);
        }
      }
      read += page.items.length;
      after = page.next;
      if (!after) break;
    }
    const most = [...met].sort(([, a], [, b]) => b.together + b.against - a.together - a.against).slice(0, FRIENDS);
    const more: AdminPlayerMore = {
      rank: season && rated?.item && rated.rating.games > 0
        ? {
            season: season.name,
            points: pointsAt(rated.rating, now),
            games: rated.rating.games,
            wins: rated.rating.wins,
            placementsLeft: placementsLeft(rated.rating),
          }
        : null,
      // Without the code, which lets anybody in
      leagues: joined.map(({ name, mine, members, status }) => ({ name, mine, members, status })),
      friends: await Promise.all(most.map(async ([other, times]) => ({ person: personOf(other, await accounts.get(other)), ...times }))),
    };
    res.json({ ok: true, ...more });
  }));

  router.get('/players/:id/networks', may('networks'), handle(async (req, res) => {
    const found = await networks.of(String(req.params.id));
    const named = await Promise.all(found.map(async (n) => ({ ...n, others: await Promise.all(n.others.map(person)) })));
    res.json({ ok: true, networks: named } satisfies AdminNetworks & { ok: true });
  }));

  router.get('/odd-pairs', may('players'), handle(async (req, res) => {
    const maySee = staffCan(actorOf(req).role, 'networks');
    const pairs = await Promise.all((await matches.oddPairs()).map(async ({ winner, loser, ...rest }) => ({
      ...rest,
      winner: await person(winner),
      loser: await person(loser),
      sameNetwork: maySee ? await networks.shared(winner, loser) : undefined,
    })));
    res.json({ ok: true, pairs } satisfies OddPairs & { ok: true });
  }));

  router.post('/odd-pairs/ok', may('players'), handle(async (req, res) => {
    if (!(await matches.clearPair(String(req.body?.id)))) return fail(res, 'NOT_FOUND');
    res.json({ ok: true });
  }));

  router.get('/players/:id/matches', handle(async (req, res) => {
    const page = await matches.history(String(req.params.id), typeof req.query.after === 'string' ? req.query.after : undefined);
    res.json({ ok: true, matches: page.items, next: page.next });
  }));

  router.post('/players/many', handle(async (req, res) => {
    const asked = parseAction(req.body?.what);
    const ids: unknown = req.body?.ids;
    const isList = Array.isArray(ids) && ids.length > 0 && ids.length <= MANY_PLAYERS && ids.every((id) => typeof id === 'string');
    if (!asked || !FOR_MANY.includes(asked.action) || !isList) return fail(res, 'INVALID');
    const failed: ManyDone['failed'] = [];
    // One after the other, so the limit for an hour counts right
    for (const id of new Set(ids as string[])) {
      const problem = await penalties.act(actorOf(req), id, asked, { isFresh: isFresh(req) });
      if (problem) failed.push({ id, code: problem.code });
    }
    directory.forget();
    res.json({ ok: true, failed });
  }));

  router.post('/players/:id', handle(async (req, res) => {
    const asked = parseAction(req.body);
    if (!asked) return fail(res, 'INVALID');
    const id = String(req.params.id);
    const failed = await penalties.act(actorOf(req), id, asked, { isFresh: isFresh(req) });
    if (failed) return fail(res, failed.code, failed.retryAt);
    directory.forget();
    res.json({ ok: true, player: await full(id) });
  }));

  return router;
}
