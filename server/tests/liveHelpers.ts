import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { expect, vi } from 'vitest';
import { Sessions } from '../src/auth/sessions.js';
import { Leagues } from '../src/leagues/leagues.js';
import { MemoryBus } from '../src/net/bus.js';
import { RoomManager } from '../src/rooms/RoomManager.js';
import { Accounts } from '../src/store/accounts.js';
import type { Db } from '../src/store/db.js';
import { MemoryQueueStore } from '../src/store/queueStore.js';
import { MemoryTableStore } from '../src/store/tableStore.js';

export interface GameServer {
  io: Server;
  rooms: RoomManager;
  url: string;
}

/** Two servers that know each other, with games and connections only: no pages, no API. */
export async function twoGameServers(db: Db, cleanups: (() => unknown)[]): Promise<[GameServer, GameServer]> {
  const [tables, queue, quick, bus] = [new MemoryTableStore(), new MemoryQueueStore(), new MemoryQueueStore(), new MemoryBus()];
  const start = async (): Promise<GameServer> => {
    const leagues = new Leagues(db);
    const accounts = new Accounts(db, leagues);
    const sessions = new Sessions(db, accounts);
    const httpServer = http.createServer();
    const io = new Server(httpServer);
    io.use(async (socket, next) => {
      const session = await sessions.verify(socket.handshake.auth.session);
      if (!session) return next(new Error('unauthorized'));
      Object.assign(socket.data, { user: session.user, startedAt: session.startedAt });
      next();
    });
    const rooms = new RoomManager(io, db, accounts, leagues, { tables, queue, quick, bus: bus.connect() });
    io.on('connection', (socket) => rooms.attachSocket(socket));
    await new Promise<void>((done) => httpServer.listen(0, '127.0.0.1', done));
    cleanups.push(async () => {
      await rooms.handOver();
      await io.close();
    });
    return { io, rooms, url: `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}` };
  };
  const both: [GameServer, GameServer] = [await start(), await start()];
  for (const s of both) s.rooms.broadcastRoomList();
  await vi.waitFor(async () => {
    for (const s of both) expect((await s.rooms.askServers({ what: 'health' })).answers).toHaveLength(2);
  }, { timeout: 5000 });
  return both;
}
