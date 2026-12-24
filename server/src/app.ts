import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { adminPage, guardPage } from './admin/page.js';
import { AdminLog } from './admin/log.js';
import { createAdminRouter } from './admin/routes.js';
import { developersOnly, hasDevSite } from './auth/developers.js';
import { checkOrigin, findSession, isAllowedOrigin, playerOf, readCookie } from './auth/http.js';
import { LiveSessions } from './auth/liveSessions.js';
import { Passes } from './auth/passes.js';
import { Sessions } from './auth/sessions.js';
import { config } from './config.js';
import { Leagues } from './leagues/leagues.js';
import { createLeagueRouter } from './leagues/routes.js';
import { createMailer, type Mailer } from './mail/mailer.js';
import { addressOf } from './net/address.js';
import { Networks } from './net/networks.js';
import { createGamesRouter } from './games/routes.js';
import { MemoryBus } from './net/bus.js';
import { createGitHub } from './reports/github.js';
import { Reports } from './reports/reports.js';
import { createRankedRouter } from './ranked/routes.js';
import { RoomManager } from './rooms/RoomManager.js';
import { availableMethods, createAuthRouter } from './routes/auth.js';
import { createDevRouter } from './routes/dev.js';
import { createDoorRouter } from './routes/door.js';
import { createMeRouter } from './routes/me.js';
import { createReportRouter } from './routes/report.js';
import { createSessionRouter } from './routes/session.js';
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
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use('/api/admin/site', express.json({ limit: '40kb' })); // its list of words can be long
  app.use(express.json({ limit: '10kb' }));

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
  const mailer = options?.mailer ?? createMailer();
  const reports = new Reports(db, createGitHub());

  const door = config.developersOnly ? developersOnly(sessions) : null;

  // API routes (also reachable via Discord's /.proxy/api/*)
  const api = express.Router();
  if (door) {
    app.use(door.pages);
    api.use(door.api);
  }
  api.use(checkOrigin, createSessionRouter(accounts, sessions), findSession(sessions));
  if (door) api.use(createDoorRouter(accounts, sessions));
  if (hasDevSite) api.use(createDevRouter(new Passes(db, accounts), accounts));
  api.use(createAuthRouter({ db, accounts, sessions, live, mailer }));
  api.use(createMeRouter(accounts, leagues, live, availableMethods(mailer)));
  api.use(createReportRouter(db, reports));
  api.use(
    createLeagueRouter(leagues, (req) => {
      const player = playerOf(req);
      return player && { ...player, name: player.name ?? '', guest: player.kind === 'guest' };
    })
  );
  app.use('/api', api);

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
    app.use(adminPage(clientDistPath));
    app.use(
      express.static(clientDistPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('/admin.html')) guardPage(res);
          else if (/\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(normalized)) {
            // The name changes with the content
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );

    app.get('*', (req, res, next) => {
      if (/^\/(api|socket\.io|assets)(\/|$)/.test(req.path)) {
        next();
        return;
      }
      sendPage(req, res, next);
    });
  }

  // No game connection without a session: from the cookie, or sent along by the Discord Activity.
  io.use(async (socket, next) => {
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

  const roomManager = new RoomManager(io, db, accounts, leagues, { ...shared, bus: live.bus });
  const networks = new Networks(db);
  io.on('connection', (socket) => {
    networks.note(socket.data.user.id, socket.request);
    roomManager.attachSocket(socket);
  });

  api.use(createRankedRouter(roomManager.ranked, accounts));
  api.use(createGamesRouter(roomManager.games, accounts));
  const log = new AdminLog(db, accounts);
  api.use('/admin', createAdminRouter({ db, accounts, rooms: roomManager, reports, live, log, networks }));

  const chores = setInterval(() => {
    Promise.all([accounts.removeDue(), reports.sendWaiting()]).catch((err: Error) => {
      console.error('[chores]', err.message);
    });
  }, CHORES_MS).unref();

  const close = async () => {
    clearInterval(chores);
    live.close();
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
