import { Router } from 'express';
import { STAFF_FRESH_MS, staffCan, type AdminMe, type AdminOverview } from '@kammelhom/engine';
import { fail, handle, sessionOf } from '../auth/http.js';
import { config } from '../config.js';
import type { Reports } from '../reports/reports.js';
import type { LiveNow, LiveSide } from '../live/liveSide.js';
import type { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { WAITING } from '../support/tickets.js';
import type { FinishedGames } from '../games/finished.js';
import type { Leagues } from '../leagues/leagues.js';
import type { RankedInfo } from '../ranked/info.js';
import type { Networks } from '../net/networks.js';
import { actorOf, adminDoor, may } from './gate.js';
import { gameRoutes } from './games.js';
import { healthRoutes } from './health.js';
import { AdminLog, personOf } from './log.js';
import { Penalties } from './penalties.js';
import { playerRoutes } from './players.js';
import { reportRoutes } from './reports.js';
import { seasonRoutes } from './seasons.js';
import { siteRoutes, type Site } from './site.js';
import { supportRoutes } from './support.js';
import { discordRoutes } from './discord.js';
import { devSiteRoutes } from './devSite.js';
import { pastGameRoutes } from './pastGames.js';
import { teamRoutes } from './team.js';
import { toolRoutes } from './tools.js';

interface AdminParts {
  db: Db;
  accounts: Accounts;
  ranked: Pick<RankedInfo, 'matches' | 'seasons'>;
  leagues: Leagues;
  games: FinishedGames;
  site: Site;
  reports: Reports;
  live: LiveSide;
  log: AdminLog;
  networks: Networks;
  /** People waiting for a match, straight from the game servers' shared memory. Only a game server has it. */
  waiting?: () => Promise<LiveNow['waiting']>;
  /** More routes behind the same door, such as `restart`. */
  extras?: Router[];
}

/** What the people who run the game see and do. Every route asks for the right it needs, see `staffCan`. */
export function createAdminRouter(parts: AdminParts): Router {
  const router = Router();
  const { db, accounts, leagues, games, site, reports, live, log, networks, waiting, extras = [] } = parts;
  const { matches, seasons } = parts.ranked;
  const penalties = new Penalties(db, accounts, matches, log, live);
  router.use(...adminDoor());

  router.get('/me', handle(async (req, res) => {
    const session = sessionOf(req)!;
    const profile = (await accounts.get(session.user.id))!;
    const { staff } = session.item;
    res.json({
      ok: true,
      ...personOf(profile.userId, profile),
      role: session.role,
      needsSignIn: !session.role,
      freshUntil: staff ? staff.at + STAFF_FRESH_MS : 0,
      login: staff?.login ?? null,
      site: config.developersOnly ? 'dev' : 'real',
    } satisfies AdminMe & { ok: true });
  }));

  router.get('/overview', may('overview'), handle(async (req, res) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
    const [range, reports, { people, tables, offline, seenAt }, waitingTickets] = await Promise.all([
      accounts.days.range(Math.floor(days)),
      matches.reports(),
      live.now(),
      staffCan(actorOf(req).role, 'support') ? db.queryIndex(WAITING, { limit: 100 }) : undefined,
    ]);
    res.json({
      ok: true, people, tables, offline, seenAt, reports: reports.items.length, moreReports: Boolean(reports.next), days: range,
      tickets: waitingTickets?.items.length,
    } satisfies AdminOverview & { ok: true });
  }));

  router.get('/log', handle(async (req, res) => {
    if (!sessionOf(req)?.role) return fail(res, 'NOT_ALLOWED');
    const after = typeof req.query.after === 'string' ? req.query.after : undefined;
    res.json({ ok: true, ...(await log.page(actorOf(req), after)) });
  }));

  router.use(reportRoutes(db, accounts, matches, penalties, log, live));
  router.use(playerRoutes(accounts, matches, penalties, log, live, networks, games, leagues));
  router.use(seasonRoutes(seasons, log));
  router.use(teamRoutes(db, accounts, log));
  router.use(gameRoutes(db, accounts, live, penalties, log));
  router.use(pastGameRoutes(accounts, games, matches, log));
  router.use(supportRoutes(db, accounts, reports, log, live));
  router.use(siteRoutes(site, log));
  router.use(healthRoutes(db, live, reports, waiting));
  router.use(discordRoutes(db, log));
  if (config.devSite) router.use(devSiteRoutes(log));
  if (config.developersOnly) router.use(toolRoutes(live, log));

  for (const extra of extras) router.use(extra);

  return router;
}
