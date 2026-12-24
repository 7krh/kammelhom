import { Router } from 'express';
import { STAFF_FRESH_MS, type AdminMe, type AdminOverview } from '@kammelhom/engine';
import { fail, handle, sessionOf } from '../auth/http.js';
import type { LiveSessions } from '../auth/liveSessions.js';
import { heldRole } from '../auth/staff.js';
import { config } from '../config.js';
import type { Reports } from '../reports/reports.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import type { Networks } from '../net/networks.js';
import { actorOf, adminDoor, may } from './gate.js';
import { gameRoutes } from './games.js';
import { healthRoutes } from './health.js';
import { AdminLog, personOf } from './log.js';
import { Penalties } from './penalties.js';
import { playerRoutes } from './players.js';
import { reportRoutes } from './reports.js';
import { seasonRoutes } from './seasons.js';
import { siteRoutes } from './site.js';
import { discordRoutes } from './discord.js';
import { devSiteRoutes } from './devSite.js';
import { pastGameRoutes } from './pastGames.js';
import { teamRoutes } from './team.js';
import { toolRoutes } from './tools.js';

interface AdminParts {
  db: Db;
  accounts: Accounts;
  rooms: RoomManager;
  reports: Reports;
  live: LiveSessions;
  log: AdminLog;
  networks: Networks;
}

/** What the people who run the game see and do. Every route asks for the right it needs, see `staffCan`. */
export function createAdminRouter({ db, accounts, rooms, reports, live, log, networks }: AdminParts): Router {
  const router = Router();
  const { matches, seasons } = rooms.ranked;
  const penalties = new Penalties(db, accounts, matches, log, live, rooms);
  router.use(...adminDoor());

  router.get('/me', handle(async (req, res) => {
    const session = sessionOf(req);
    if (session?.user.kind !== 'member') return fail(res, 'SIGN_IN_REQUIRED');
    const profile = (await accounts.get(session.user.id))!;
    const { staff } = session.item;
    res.json({
      ok: true,
      ...personOf(profile.userId, profile),
      role: session.role,
      needsSignIn: !session.role && heldRole(profile) !== undefined,
      freshUntil: staff ? staff.at + STAFF_FRESH_MS : 0,
      login: staff?.login ?? null,
      site: config.developersOnly ? 'dev' : 'real',
    } satisfies AdminMe & { ok: true });
  }));

  router.get('/overview', may('overview'), handle(async (req, res) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
    const [range, reports] = await Promise.all([accounts.days.range(Math.floor(days)), matches.reports()]);
    res.json({
      ok: true, ...rooms.counts(), reports: reports.items.length, moreReports: Boolean(reports.next), days: range,
    } satisfies AdminOverview & { ok: true });
  }));

  router.get('/log', handle(async (req, res) => {
    if (!sessionOf(req)?.role) return fail(res, 'NOT_ALLOWED');
    const after = typeof req.query.after === 'string' ? req.query.after : undefined;
    res.json({ ok: true, ...(await log.page(actorOf(req), after)) });
  }));

  router.use(reportRoutes(db, accounts, matches, penalties, log, live));
  router.use(playerRoutes(accounts, matches, penalties, log, rooms, networks));
  router.use(seasonRoutes(seasons, log));
  router.use(teamRoutes(db, accounts, log));
  router.use(gameRoutes(accounts, rooms, penalties, log));
  router.use(pastGameRoutes(accounts, rooms.games, matches, log));
  router.use(siteRoutes(rooms.site, log));
  router.use(healthRoutes(rooms, reports));
  router.use(discordRoutes(db, log));
  if (config.devSite) router.use(devSiteRoutes(log));
  if (config.developersOnly) router.use(toolRoutes(rooms, log));

  return router;
}
