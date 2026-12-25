import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { watchErrors } from '../admin/errorLog.js';
import { AdminLog } from '../admin/log.js';
import { ecsSwitch, gameServerRoutes } from '../admin/gameServer.js';
import { readPages } from '../admin/page.js';
import { ecsRestart, restartRoutes } from '../admin/restart.js';
import { Site } from '../admin/site.js';
import { createApi, createApp } from '../api.js';
import { isSame } from '../auth/crypto.js';
import { developersOnly } from '../auth/developers.js';
import { Sessions } from '../auth/sessions.js';
import { config } from '../config.js';
import { FinishedGames } from '../games/finished.js';
import { Leagues } from '../leagues/leagues.js';
import type { Job, LiveOrder } from '../live/liveSide.js';
import { LiveQueued } from '../live/queued.js';
import { livePassRoutes } from '../live/staffPass.js';
import { createMailer } from '../mail/mailer.js';
import { backgroundDone, inBackground } from '../net/background.js';
import { Networks } from '../net/networks.js';
import { shareLimits } from '../net/rateLimit.js';
import { sendTo, type Send } from '../net/sqs.js';
import { RankedInfo } from '../ranked/info.js';
import { createGitHub } from '../reports/github.js';
import { Reports } from '../reports/reports.js';
import { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { answerEvent, refusal } from './adapter.js';
import { lambdaDb } from './db.js';

/** Work nobody waits for, such as a message to Discord, delays the answer at most this long. */
const BACKGROUND_MS = 5000;

const noQueue: Send<unknown> = async () => {
  throw new Error('ORDERS_QUEUE_URL is not set');
};

export type WebHandler = (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2>;

/** The API without a game server. The options are for tests. */
export function createWeb(
  only: 'players' | 'admin', options: { db?: Db; orders?: Send<LiveOrder>; jobs?: Send<Job>; giveUpMs?: number } = {}
): WebHandler {
  const { edgeSecret } = config;
  if (edgeSecret.length < 16) throw new Error('EDGE_SECRET must be set to at least 16 characters');
  const db = options.db ?? lambdaDb();
  const errors = watchErrors(db, null);
  shareLimits(db); // before the routes are made

  const leagues = new Leagues(db);
  const accounts = new Accounts(db, leagues);
  const sessions = new Sessions(db, accounts);
  const orders = options.orders ?? (config.ordersQueueUrl ? sendTo<LiveOrder>(config.ordersQueueUrl) : noQueue);
  const jobs = options.jobs ?? (config.jobsQueueUrl ? sendTo<Job>(config.jobsQueueUrl) : null);
  const live = new LiveQueued(db, orders, options.giveUpMs);
  const site = new Site(db, () => {}, () => inBackground(live.siteChanged(), 'site'), false);
  const log = new AdminLog(db, accounts);
  const restart = config.restartService ? ecsRestart(config.restartService) : null;
  const switches = config.developersOnly && config.restartService ? [gameServerRoutes(log, ecsSwitch(config.restartService))] : [];

  const app = createApp();
  app.use('/api', createApi({
    ...{ db, accounts, sessions, leagues, live, site, log },
    adminExtras: [livePassRoutes(), restartRoutes(db, log, restart), ...switches],
    mailer: createMailer(jobs),
    reports: new Reports(db, createGitHub(), jobs),
    ranked: new RankedInfo(db, accounts, {
      get play() {
        return site.play;
      },
      isPaused: (mode) => site.isClosed(mode),
    }),
    games: new FinishedGames(db),
    networks: new Networks(db),
    door: config.developersOnly ? developersOnly(sessions) : null,
    pages: only === 'admin' ? readPages(fileURLToPath(new URL('.', import.meta.url))) : undefined,
    before: (_req, _res, next) => void site.refresh().then(() => next(), next),
  }, only));
  const host = new URL(config.publicUrl).host;

  return async (event) => {
    // Neither header may reach the app, where it could end up in a log
    const { 'x-origin-secret': secret = '', 'x-viewer-address': viewer = '', ...headers } = event.headers;
    if (!isSame(secret, edgeSecret)) return refusal(403, 'NOT_ALLOWED');
    if (!isIP(viewer)) {
      // Without it, nobody can be limited
      console.error('[http] CloudFront sent no viewer address');
      await errors.save();
      return refusal(503, 'UNAVAILABLE');
    }
    const answer = await answerEvent(app, { ...event, headers }, viewer, host).catch((err: unknown) => {
      console.error('[http] no answer:', err);
      return refusal(503, 'UNAVAILABLE');
    });
    await backgroundDone(BACKGROUND_MS);
    await errors.save();
    return answer;
  };
}
