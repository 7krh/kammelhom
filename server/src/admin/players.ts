import { Router } from 'express';
import type { AdminPlayer, AdminPlayers } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { heldRole, isAbove } from '../auth/staff.js';
import { cleanText } from '../net/parse.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { Matches } from '../ranked/matches.js';
import type { Accounts, Profile } from '../store/accounts.js';
import { Directory } from './directory.js';
import { actorOf, isFresh, may } from './gate.js';
import { personOf, type AdminLog } from './log.js';
import { parseAction, type Penalties } from './penalties.js';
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
});

export function playerRoutes(
  accounts: Accounts, matches: Matches, penalties: Penalties, log: AdminLog, rooms: RoomManager
): Router {
  const router = Router();
  const directory = new Directory(accounts, rooms);
  router.use('/players', may('players'));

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

  router.get('/players/:id/matches', handle(async (req, res) => {
    const page = await matches.history(String(req.params.id), typeof req.query.after === 'string' ? req.query.after : undefined);
    res.json({ ok: true, matches: page.items, next: page.next });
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
