import type { Namespace, Server, Socket } from 'socket.io';
import { staffCan, type AdminGames, type StaffOver, type StaffOverview, type StaffRole, type WatchedGame } from '@kammelhom/engine';
import type { AdminLog } from '../admin/log.js';
import type { developersOnly } from '../auth/developers.js';
import { isAllowedOrigin } from '../auth/http.js';
import { isSignedIn, sessionUser, type Session } from '../auth/sessions.js';
import { roleInForce } from '../auth/staff.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { GamesAnswer, WatchAnswer } from '../rooms/staffActions.js';
import { FOLLOW_MS } from '../rooms/watching.js';
import type { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { waitingNow } from './here.js';
import { gamesFor, mayWatch, mergeGames, readPass, Visits, type StaffPass } from './staffPass.js';

interface StaffParts {
  io: Server;
  db: Db;
  accounts: Accounts;
  rooms: RoomManager;
  log: AdminLog;
  /** The dev site's door. The check of players' connections does not cover this namespace. */
  door: Pick<ReturnType<typeof developersOnly>, 'mayEnter'> | null;
}
interface StaffData {
  pass: StaffPass;
  role: StaffRole;
  checkedAt: number;
  overview?: string;
  games?: string;
  gamesAt?: number;
}
type StaffSocket = Socket<Record<string, never>, Record<string, (data: unknown) => void>, Record<string, never>, StaffData>;

/** Together less than a minute: so long at most somebody goes on looking after losing the role, also when the database is down. */
const CHECK_MS = 15_000;
const TRUST_MS = 40_000;
const LOOK_MS = 2000;
/** When only the time of the last move is new. */
const MOVES_MS = 10_000;
const MOST_CONNECTIONS = 10;
/** A table that moves to another server is nowhere for a moment. */
const MOST_MISSES = 3;

const needs = ({ roomId }: StaffPass) => (roomId === undefined ? 'games' : 'watch');

/**
 * The admin page sees the live games here, through a connection of its own. It is no player: it counts
 * nowhere and nothing it sends is read. Without such a connection, nothing here runs.
 */
export class StaffLive {
  private staff: Namespace<Record<string, never>, Record<string, (data: unknown) => void>, Record<string, never>, StaffData>;
  private checks: NodeJS.Timeout | null = null;
  private looks: NodeJS.Timeout | null = null;
  private isLooking = false;
  private waiting: StaffOverview['waiting'] = { ranked: 0, quick: 0 };
  private visits: Visits;

  constructor(private parts: StaffParts) {
    this.visits = new Visits(parts.db, parts.log);
    this.staff = parts.io.of('/staff');
    this.staff.use((socket, next) => {
      this.admit(socket).then(
        (refused) => next(refused ? new Error(refused) : undefined),
        (err: Error) => {
          console.error('[staff] could not check a connection:', err.message);
          next(new Error('UNAVAILABLE'));
        }
      );
    });
    this.staff.on('connection', (socket) => this.open(socket));
  }

  // --- Who gets in ---

  private async admit(socket: StaffSocket): Promise<StaffOver['code'] | null> {
    const { headers, auth } = socket.handshake;
    const pass = isAllowedOrigin(headers) ? readPass(auth.pass) : null;
    const role = pass && (await this.roleOf(pass, socket));
    if (!role) return 'NOT_ALLOWED';
    if (this.sockets().filter((s) => s.data.pass.userId === pass.userId).length >= MOST_CONNECTIONS) return 'LIMIT';
    Object.assign(socket.data, { pass, role, checkedAt: Date.now() } satisfies StaffData);
    return null;
  }

  /** The role this session has right now, if it is enough for what the pass is for. */
  private async roleOf(pass: StaffPass, { handshake }: StaffSocket): Promise<StaffRole | null> {
    const { db, accounts, door } = this.parts;
    const [item, profile] = await Promise.all([
      db.get<Session['item']>({ pk: pass.session, sk: 'SESSION' }),
      accounts.get(pass.userId),
    ]);
    if (!item || item.userId !== pass.userId || !isSignedIn(profile, item.startedAt)) return null;
    const role = roleInForce(profile, item.staff);
    const session: Session = { user: sessionUser(profile), role, startedAt: item.startedAt, item };
    if (door && !door.mayEnter(handshake.headers, session)) return null;
    return role && staffCan(role, needs(pass)) ? role : null;
  }

  private sockets(): StaffSocket[] {
    return [...this.staff.sockets.values()];
  }

  /** Looks at the roles again: of everyone, or of an account that changed. */
  async check(userId?: string): Promise<void> {
    await Promise.all(
      this.sockets().map(async (socket) => {
        const { data } = socket;
        if (userId !== undefined && data.pass.userId !== userId) return;
        if (Date.now() - data.checkedAt > TRUST_MS) return this.hangUp(socket, 'UNAVAILABLE');
        const at = Date.now();
        try {
          const role = await this.roleOf(data.pass, socket);
          if (role) Object.assign(data, { role, checkedAt: at });
          else this.hangUp(socket, 'NOT_ALLOWED');
        } catch (err) {
          console.error('[staff] could not check a role:', (err as Error).message);
        }
      })
    );
  }

  private hangUp(socket: StaffSocket, code: StaffOver['code']): void {
    if (!socket.connected) return;
    socket.emit('staff:over', { code } satisfies StaffOver);
    socket.disconnect(true);
  }

  private open(socket: StaffSocket): void {
    this.checks ??= setInterval(() => void this.check(), CHECK_MS).unref();
    socket.on('disconnect', () => {
      if (this.staff.sockets.size === 0) this.close();
    });
    const { roomId } = socket.data.pass;
    if (roomId !== undefined) this.watch(socket, roomId);
    else if (!this.isLooking) void this.look();
  }

  /** The connections themselves end with the server. */
  close(): void {
    if (this.checks) clearInterval(this.checks);
    if (this.looks) clearTimeout(this.looks);
    this.checks = this.looks = null;
  }

  // --- All games ---

  private async look(): Promise<void> {
    if (this.looks) clearTimeout(this.looks);
    this.looks = null;
    this.isLooking = true;
    const { rooms } = this.parts;
    try {
      const [{ answers, silent }, waiting] = await Promise.all([
        rooms.askServers<GamesAnswer>({ what: 'games' }),
        waitingNow(rooms).catch(() => this.waiting),
      ]);
      this.waiting = waiting;
      const games = mergeGames(answers);
      const overview: StaffOverview = { ...rooms.counts(), waiting };
      for (const socket of this.sockets()) if (socket.data.pass.roomId === undefined) this.send(socket, overview, { games, silent });
    } catch (err) {
      console.error('[staff] could not look at the games:', (err as Error).message);
    }
    this.isLooking = false;
    if (this.sockets().some((s) => s.data.pass.roomId === undefined)) this.looks = setTimeout(() => void this.look(), LOOK_MS).unref();
  }

  private send(socket: StaffSocket, overview: StaffOverview, all: AdminGames): void {
    const { data } = socket;
    const counts = JSON.stringify(overview);
    if (counts !== data.overview) socket.emit('staff:overview', overview);
    data.overview = counts;
    const shown: AdminGames = { ...all, games: gamesFor(data.role, all.games) };
    // Somewhere a card is played all the time: that alone does not send the whole list
    const text = JSON.stringify(shown, (key, value: unknown) => (key === 'lastMoveAt' ? undefined : value));
    if (text === data.games && Date.now() - (data.gamesAt ?? 0) < MOVES_MS) return;
    Object.assign(data, { games: text, gamesAt: Date.now() });
    socket.emit('staff:games', shown);
  }

  // --- One game ---

  private watch(socket: StaffSocket, roomId: string): void {
    const { rooms } = this.parts;
    const { data } = socket;
    let news = 0;
    let misses = 0;
    let last = '';
    const show = (seen: WatchedGame | null) => {
      news += 1;
      misses = 0;
      if (!seen) return this.hangUp(socket, 'NOT_FOUND');
      if (!mayWatch(data.role, seen.game)) return this.hangUp(socket, 'NOT_ALLOWED');
      const text = JSON.stringify(seen);
      if (text === last || !socket.connected) return;
      last = text;
      this.visits.note({ id: data.pass.userId, role: data.role }, seen.game);
      socket.emit('staff:watched', seen);
    };
    // Asking again keeps the news coming, brings what got lost on the way, and tells when no server has the table
    const ask = async () => {
      const before = news;
      const { answers, silent } = await rooms.askServers<WatchAnswer>({ what: 'watch', roomId, follower: rooms.serverId });
      if (!socket.connected || news !== before) return; // something newer came meanwhile
      const found = answers.find((a) => a !== 'none');
      if (found) show(found);
      else if (last === '' || ++misses >= MOST_MISSES) this.hangUp(socket, silent > 0 ? 'UNAVAILABLE' : 'NOT_FOUND');
    };
    const askSafely = () => void ask().catch((err: Error) => console.error('[staff] could not look at a game:', err.message));
    const stop = rooms.watching.watch(roomId, show);
    const timer = setInterval(askSafely, FOLLOW_MS).unref();
    socket.on('disconnect', () => {
      clearInterval(timer);
      stop();
    });
    askSafely();
  }
}
