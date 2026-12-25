import express, { Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import type { AdminLog } from './admin/log.js';
import { adminPage, type Pages } from './admin/page.js';
import { createAdminRouter } from './admin/routes.js';
import type { Site } from './admin/site.js';
import { hasDevSite, type developersOnly } from './auth/developers.js';
import { checkOrigin, fail, findSession, playerOf } from './auth/http.js';
import { Passes } from './auth/passes.js';
import type { Sessions } from './auth/sessions.js';
import type { FinishedGames } from './games/finished.js';
import { createGamesRouter } from './games/routes.js';
import type { Leagues } from './leagues/leagues.js';
import { createLeagueRouter } from './leagues/routes.js';
import type { LiveNow, LiveSide } from './live/liveSide.js';
import type { Mailer } from './mail/mailer.js';
import { addressOf } from './net/address.js';
import type { Networks } from './net/networks.js';
import { KeyedBuckets } from './net/rateLimit.js';
import type { RankedInfo } from './ranked/info.js';
import { createRankedRouter } from './ranked/routes.js';
import type { Reports } from './reports/reports.js';
import { availableMethods, createAuthRouter } from './routes/auth.js';
import { createDevRouter } from './routes/dev.js';
import { createDoorRouter } from './routes/door.js';
import { createMeRouter } from './routes/me.js';
import { createReportRouter } from './routes/report.js';
import { createSessionRouter } from './routes/session.js';
import { createSupportRouter } from './routes/support.js';
import type { Accounts } from './store/accounts.js';
import type { Db } from './store/db.js';

export interface ApiParts {
  db: Db;
  accounts: Accounts;
  sessions: Sessions;
  leagues: Leagues;
  mailer: Mailer | null;
  reports: Reports;
  live: LiveSide;
  ranked: RankedInfo;
  games: FinishedGames;
  site: Site;
  log: AdminLog;
  networks: Networks;
  /** Only on the dev site. */
  door: ReturnType<typeof developersOnly> | null;
  /** Only a game server has it, see `AdminParts`. */
  waiting?: () => Promise<LiveNow['waiting']>;
  /** Runs before everything that needs a session. */
  before?: RequestHandler;
  adminExtras?: Router[];
  /** Where CloudFront brings requests for /admin, see gate.js. */
  pages?: Pages;
}

/** An app with the headers every answer has. */
export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  return app;
}

/** The game knows by its `code` that an answer came from here, and not from something in front that broke. */
const failWithCode: ErrorRequestHandler = (err: { status?: number }, req, res, next) => {
  if (res.headersSent) return next(err);
  const { status = 500 } = err;
  if (status >= 400 && status < 500) return void res.status(status).json({ ok: false, code: 'INVALID' });
  console.error(`[http] ${req.method} ${req.path} failed`, err);
  fail(res, 'UNAVAILABLE');
};

/** Before anything is read from the database. Generous, because Discord players can share an address. */
function slowDown(): RequestHandler {
  const buckets = new KeyedBuckets(300, 40);
  return (req, res, next) => (buckets.take(addressOf(req)) ? next() : fail(res, 'LIMIT'));
}

/**
 * Everything under /api, for a game server and for the Lambdas. It knows nothing of the live games but
 * `live`. With `only`, the routes of the other half do not exist at all.
 */
export function createApi(parts: ApiParts, only?: 'players' | 'admin'): Router {
  const { db, accounts, sessions, leagues, mailer, reports, live, ranked, games, door, before } = parts;
  const api = Router();
  api.use(slowDown());
  api.use('/admin/site', express.json({ limit: '40kb' })); // its list of words can be long
  api.use(express.json({ limit: '10kb' }));
  if (door) api.use(door.api);
  api.use(checkOrigin);
  if (only !== 'admin') api.use(createSessionRouter(accounts, sessions, live));
  if (before) api.use(before);
  api.use(findSession(sessions));

  if (only !== 'admin') {
    if (door) api.use(createDoorRouter(accounts, sessions));
    if (hasDevSite) api.use(createDevRouter(new Passes(db, accounts)));
    api.use(createAuthRouter({ db, accounts, sessions, live, mailer }));
    api.use(createMeRouter(db, accounts, leagues, live, availableMethods(mailer)));
    api.use(createReportRouter(db, reports));
    api.use(createSupportRouter(db));
    api.use(
      createLeagueRouter(leagues, (req) => {
        const player = playerOf(req);
        return player && { ...player, name: player.name ?? '', guest: player.kind === 'guest' };
      })
    );
    api.use(createRankedRouter(ranked, accounts));
    api.use(createGamesRouter(games, accounts));
  }
  if (parts.pages) api.get('/admin/page', adminPage(parts.pages, door));
  if (only !== 'players') api.use('/admin', createAdminRouter({ ...parts, extras: parts.adminExtras }));
  api.use((_req, res) => fail(res, 'NOT_FOUND'));
  api.use(failWithCode);
  return api;
}
