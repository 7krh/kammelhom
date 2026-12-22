import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { Sessions } from './auth/sessions.js';
import { config } from './config.js';
import { RoomManager } from './rooms/RoomManager.js';
import { createAuthRouter } from './routes/auth.js';
import type { TableStore } from './store/tableStore.js';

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
  tableStore?: TableStore;
}): KammelhomServerInstance {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  const sessions = new Sessions(config.sessionSecret);

  // API routes (also reachable via Discord's /.proxy/api/*)
  app.use('/api', createAuthRouter(sessions));

  // Serve the built client
  const clientDistPath =
    options?.clientDistPath ?? path.resolve(__dirname, '../../client/dist');

  if (fs.existsSync(clientDistPath)) {
    app.use(
      express.static(clientDistPath, {
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('/index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (/\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(normalized)) {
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
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    path: '/socket.io',
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  // No game connection without a session the server itself signed.
  io.use((socket, next) => {
    const user = sessions.verify(socket.handshake.auth.session);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  const roomManager = new RoomManager(io, undefined, options?.tableStore);
  io.on('connection', (socket) => {
    roomManager.attachSocket(socket);
  });

  const close = async () => {
    await roomManager.handOver();
    await new Promise<void>((resolve) => {
      roomManager.accountStore.flush();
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
