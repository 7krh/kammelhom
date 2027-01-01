import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { adminPage, readPages, sendNotFound } from './admin/page.js';
import { AdminLog } from './admin/log.js';
import { restartRoutes } from './admin/restart.js';
import { createApi, createApp } from './api.js';
import { developersOnly } from './auth/developers.js';
import { findSession, isAllowedOrigin, readCookie } from './auth/http.js';
import { LiveSessions } from './auth/liveSessions.js';
import { Sessions } from './auth/sessions.js';
import { config } from './config.js';
import { Leagues } from './leagues/leagues.js';
import { liveHere, waitingNow } from './live/here.js';
import { startBeat } from './live/beat.js';
import type { Job } from './live/liveSide.js';
import { sqsQueue, startOrders } from './live/orders.js';
import { livePassRoutes } from './live/staffPass.js';
import { StaffLive } from './live/staffSocket.js';
import { createMailer, type Mailer } from './mail/mailer.js';
import { addressOf } from './net/address.js';
import { Networks } from './net/networks.js';
import { MemoryBus } from './net/bus.js';
import { KeyedBuckets } from './net/rateLimit.js';
import { sendTo } from './net/sqs.js';
import { createGitHub } from './reports/github.js';
import { Reports } from './reports/reports.js';
import { tellAboutTickets } from './support/news.js';
import { RoomManager } from './rooms/RoomManager.js';
import { Accounts } from './store/accounts.js';
import type { Db } from './store/db.js';
import { MemoryDb } from './store/memoryDb.js';
import { MemoryQueueStore } from './store/queueStore.js';
import { MemoryTableStore } from './store/tableStore.js';
import type { SharedLink } from './store/valkey.js';

/** How often accounts whose time is up are deleted, and waiting problem reports are sent. */
const CHORES_MS = 10 * 60_000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface KammelhomServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: Server;
  roomManager: RoomManager;
  close: () => Promise<void>;
}

export function createKammelhomServer(options?: {
  clientDistPath?: string;
  /** Shared by several servers, so one can continue another's tables. */
  shared?: SharedLink;
  /** Accounts and everything else that lasts. Without it, they are gone when the server stops. */
  db?: Db;
  mailer?: Mailer | null;
}): KammelhomServerInstance {
  const app = createApp();
  app.set('trust proxy', config.trustProxy);

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    path: '/socket.io',
    maxHttpBufferSize: 16 * 1024,
    // Every move sends the whole table again, nearly unchanged. Compressing against the messages before it
    // makes that many times smaller. The small windows keep the memory per player low.
    perMessageDeflate: {
      threshold: 256,
      serverMaxWindowBits: 13,
      clientNoContextTakeover: true,
      zlibDeflateOptions: { level: 1, memLevel: 5 },
    },
    pingInterval: 25000,
    pingTimeout: 20000,
    allowRequest: (req, done) => done(null, isAllowedOrigin(req.headers)),
  });

  const db = options?.db ?? new MemoryDb();
  const leagues = new Leagues(db);
  const accounts = new Accounts(db, leagues);
  const sessions = new Sessions(db, accounts);
  const shared = options?.shared ?? {
    tables: new MemoryTableStore(),
    queue: new MemoryQueueStore(),
    quick: new MemoryQueueStore(),
    bus: new MemoryBus().connect(),
  };
  const live = new LiveSessions(io, shared.bus, accounts);
  /** With a worker, the mail, the reports and the chores are its work. */
  const jobs = config.jobsQueueUrl ? sendTo<Job>(config.jobsQueueUrl) : null;
  const mailer = options?.mailer ?? createMailer(jobs);
  const reports = new Reports(db, createGitHub(), jobs);

  const door = config.developersOnly ? developersOnly(sessions) : null;

  const roomManager = new RoomManager(io, db, accounts, leagues, { ...shared, bus: live.bus });
  const networks = new Networks(db);
  const log = new AdminLog(db, accounts);
  const liveSide = liveHere(roomManager, live);

  const staffLive = new StaffLive({ io, db, accounts, rooms: roomManager, log, door });
  live.onCheck = (userId) => void staffLive.check(userId);
  /** They stop before the tables are handed over. */
  const liveExtras: { close(): void | Promise<void> }[] = [staffLive, startBeat(db, roomManager)];
  if (config.ordersQueueUrl) liveExtras.push(startOrders({ queue: sqsQueue(config.ordersQueueUrl), db, rooms: roomManager, live }));

  // API routes (also reachable via Discord's /.proxy/api/*)
  const api = createApi({
    ...{ db, accounts, sessions, leagues, mailer, reports, log, networks, door },
    adminExtras: [livePassRoutes(), restartRoutes(db, log, null)],
    live: liveSide,
    ranked: roomManager.ranked,
    games: roomManager.games,
    site: roomManager.site,
    waiting: () => waitingNow(roomManager),
  });
  if (door) app.use(door.pages);
  // The second door, for when the website's own API is away: the same routes and the same checks
  app.use(['/api', '/server/api'], api);

  // Serve the built client
  const clientDistPath =
    options?.clientDistPath ?? path.resolve(__dirname, '../../client/dist');

  const indexPath = path.join(clientDistPath, 'index.html');
  if (fs.existsSync(indexPath)) {
    // Link previews need the full address of their picture
    const page = fs.readFileSync(indexPath, 'utf8').replaceAll('__SITE_URL__', config.publicUrl);
    const sendPage: express.RequestHandler = (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(page);
    };
    app.get('/index.html', sendPage);
    // On AWS, infra/modules/game/gate.js answers this
    if (config.discordClientId) app.get('/discord', (_req, res) => res.redirect(`https://discord.com/oauth2/authorize?client_id=${config.discordClientId}&scope=applications.commands`));
    const pages = readPages(clientDistPath);
    app.get('/admin', findSession(sessions), adminPage(pages, door));
    // Odd spellings reach the files too
    app.get(/^\/+(admin|404)(\.|%2e)html$/i, (_req, res) => sendNotFound(res, pages));
    app.use(
      express.static(clientDistPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (/\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(normalized)) {
            // The name changes with the content
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );

    app.get('*', (req, res, next) => {
      if (/^\/(api|server|socket\.io|assets)(\/|$)/.test(req.path)) {
        next();
        return;
      }
      // Discord opens the game with frame_id
      if (req.path === '/' || req.query.frame_id !== undefined) sendPage(req, res, next);
      else sendNotFound(res, pages);
    });
  }

  // No game connection without a session: from the cookie, or sent along by the Discord Activity.
  // As generous as the API: after a release, everybody comes back at once
  const connections = new KeyedBuckets(300, 40);
  io.use(async (socket, next) => {
    if (!connections.take(addressOf(socket.request))) return next(new Error('unavailable'));
    const { auth, headers } = socket.handshake;
    try {
      const token = auth.session ?? readCookie(headers, 'session');
      const session = await sessions.verify(token);
      if (!session || (door && !door.mayEnter(headers, session))) return next(new Error('unauthorized'));
      Object.assign(socket.data, { address: addressOf(socket.request), user: session.user, startedAt: session.startedAt, endsAt: session.endsAt });
      next();
    } catch (err) {
      console.error('[session] could not check a connection:', (err as Error).message);
      next(new Error('unavailable'));
    }
  });

  io.on('connection', (socket) => {
    networks.note(socket.data.user.id, socket.request);
    roomManager.attachSocket(socket);
  });

  const chores = jobs ? undefined : setInterval(() => {
    Promise.all([accounts.removeDue(), reports.sendWaiting(), tellAboutTickets(db)]).catch((err: Error) => {
      console.error('[chores]', err.message);
    });
  }, CHORES_MS).unref();

  const close = async () => {
    clearInterval(chores);
    live.close();
    for (const extra of liveExtras) await extra.close();
    await roomManager.handOver();
    await new Promise<void>((resolve) => {
      io.close(() => {
        if (httpServer.listening) {
          httpServer.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
  };

  return { app, httpServer, io, roomManager, close };
}
