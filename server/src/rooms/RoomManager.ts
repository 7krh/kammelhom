import { randomInt, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  createClientView,
  createMatchState,
  startMatch,
  teamOf,
  type Seat,
  type SeatPlayer,
} from '@kammelhom/engine';
import { userOf } from '../auth/sessions.js';
import { config } from '../config.js';
import { createLimits, createListener, type Ack } from '../net/listen.js';
import type { JoinRequest } from '../net/parse.js';
import { KeyedBuckets } from '../net/rateLimit.js';
import { AccountStore, isValidVoiceActor, type VoiceActorId } from '../store/accountStore.js';
import { MemoryTableStore, type TableStore } from '../store/tableStore.js';
import { registerGameHandlers } from './gameHandlers.js';
import { registerLobbyHandlers } from './lobbyHandlers.js';
import { countHumanPlayers, ensureDistinctBotVoices, makeBot, SEATS } from './seats.js';
import { SharedTables } from './sharedTables.js';
import { createTable } from './table.js';
import { RoomTurns, type RoomOutput } from './turns.js';
import type { PublicRoomSummary, RoomContext } from './types.js';
import { buildMeta, buildSpectatorView } from './views.js';

const MAX_SOCKETS_PER_ACCOUNT = 5;
/** How long a table waits for its players to reconnect. */
const EMPTY_ROOM_MS = 5 * 60 * 1000;

/** Owns the open rooms: who sits where, joining, leaving and sending each player their own view. */
export class RoomManager implements RoomOutput {
  private rooms = new Map<string, RoomContext>();
  private socketToRoom = new Map<string, string>();
  private limits = createLimits();
  private passwordTries = new KeyedBuckets(5, 0.1);
  private roomListTimer: NodeJS.Timeout | null = null;
  private tables: SharedTables;
  readonly turns = new RoomTurns(this);

  constructor(
    private io: Server,
    readonly accountStore: AccountStore = new AccountStore(),
    tableStore: TableStore = new MemoryTableStore()
  ) {
    this.tables = new SharedTables(tableStore, config.tableLeaseMs, (ctx) => this.letGo(ctx));
    setInterval(() => this.removeEmptyRooms(), 60 * 1000).unref();
  }

  attachSocket(socket: Socket): void {
    const userId = userOf(socket).id;
    const open = [...this.io.sockets.sockets.values()].filter((s) => userOf(s).id === userId);
    if (open.length > MAX_SOCKETS_PER_ACCOUNT) {
      socket.disconnect(true);
      return;
    }
    const listen = createListener(socket, this.limits);
    registerLobbyHandlers(listen, socket, this);
    registerGameHandlers(listen, socket, this);
    socket.on('disconnect', () => this.leave(socket, false));
  }

  // --- Lookups ---

  getPublicRooms(): PublicRoomSummary[] {
    const list: PublicRoomSummary[] = [];
    for (const ctx of this.rooms.values()) {
      const humanCount = countHumanPlayers(ctx);
      if (humanCount === 0 && ctx.spectators.size === 0) continue;
      // Reachable only by people who were given the code
      if (ctx.isPrivate && !ctx.password) continue;
      list.push({
        roomId: ctx.state.roomId,
        hostName: ctx.hostName,
        hostAvatarUrl: ctx.hostAvatarUrl,
        playerCount: humanCount,
        maxPlayers: 4,
        spectatorCount: ctx.spectators.size,
        phase: ctx.state.phase,
        ruleMode: ctx.state.settings.ruleMode,
        turnTimeoutSec: ctx.state.settings.turnTimeoutSec,
        targetScore: ctx.state.settings.targetScore,
        isPrivate: ctx.isPrivate,
        hasPassword: Boolean(ctx.password),
        discordInstanceId: ctx.discordInstanceId,
        createdAt: ctx.createdAt,
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  findActiveRoomForUser(userId: string): string | null {
    for (const ctx of this.rooms.values()) {
      if (ctx.state.phase === 'match_over') continue;
      if (this.seatOfUser(ctx, userId) !== undefined) return ctx.state.roomId;
    }
    return null;
  }

  getRoomForSocket(socketId: string): RoomContext | undefined {
    const roomId = this.socketToRoom.get(socketId);
    return roomId ? this.rooms.get(roomId) : undefined;
  }

  requireSeated(socketId: string): { ctx?: RoomContext; seat?: Seat } {
    const ctx = this.getRoomForSocket(socketId);
    if (!ctx) return {};
    return { ctx, seat: ctx.seatBySocket.get(socketId) };
  }

  private seatOfUser(ctx: RoomContext, userId: string): Seat | undefined {
    return SEATS.find((s) => !ctx.state.players[s].isBot && ctx.state.players[s].id === userId);
  }

  // --- Tables shared between servers ---

  private async newRoomCode(): Promise<string> {
    for (let i = 0; i < 20; i++) {
      const code = String(randomInt(1000, 10_000));
      if (!this.rooms.has(code) && (await this.tables.reserve(code))) return code;
    }
    return String(randomInt(100_000, 1_000_000));
  }

  /** Brings a table here if its server is gone. False while another server still runs it. */
  private async bringHere(roomId: string): Promise<boolean> {
    // A crashed server keeps its tables until its lease ends
    const giveUpAt = Date.now() + config.tableLeaseMs + 1000;
    while (!this.rooms.has(roomId)) {
      const found = await this.tables.take(roomId);
      if (found === 'missing' || this.rooms.has(roomId)) return true;
      if (found !== 'busy') {
        this.adopt(found);
        return true;
      }
      if (Date.now() > giveUpAt) return false;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return true;
  }

  private adopt(ctx: RoomContext): void {
    ctx.emptySince = Date.now();
    this.rooms.set(ctx.state.roomId, ctx);
    this.turns.restore(ctx, config.tableReturnMs);
    setTimeout(() => {
      if (this.rooms.get(ctx.state.roomId) !== ctx) return;
      for (const s of SEATS) {
        if (!ctx.state.players[s].isBot && !ctx.socketBySeat[s]) this.vacate(ctx, s, false);
      }
    }, config.tableReturnMs).unref();
  }

  /** Another server runs this table now, so its players must reconnect to reach it. */
  private letGo(ctx: RoomContext): void {
    this.turns.clearAllTimers(ctx);
    this.rooms.delete(ctx.state.roomId);
    for (const socketId of [...ctx.seatBySocket.keys(), ...ctx.spectators.keys()]) {
      this.socketToRoom.delete(socketId);
      this.io.sockets.sockets.get(socketId)?.disconnect(true);
    }
    this.broadcastRoomList();
  }

  async handOver(): Promise<void> {
    for (const ctx of this.rooms.values()) this.turns.clearAllTimers(ctx);
    await this.tables.handOver();
  }

  // --- Joining and leaving ---

  async findAndJoin(socket: Socket, req: JoinRequest, ack: Ack): Promise<void> {
    try {
      const roomId = req.roomId || (await this.newRoomCode());
      const here = await this.bringHere(roomId);
      if (!socket.connected) return;
      const ctx = this.rooms.get(roomId);
      const seatIsGone = !ctx || this.seatOfUser(ctx, userOf(socket).id) === undefined;
      if (here && req.rejoin && seatIsGone) ack({ ok: false, error: 'انتهت الجلسة أثناء انقطاع الاتصال' });
      else if (here) this.join(socket, { ...req, roomId }, ack);
      else ack({ ok: false, error: 'تعذر الوصول إلى الجلسة، حاول بعد قليل' });
    } catch (err) {
      console.error('[socket] room:join failed', err);
      ack({ ok: false, error: 'حدث خطأ غير متوقع' });
    }
  }

  private join(socket: Socket, req: JoinRequest, ack: Ack): void {
    const user = userOf(socket);
    const { roomId } = req;
    const name = user.name || req.playerName || 'لاعب';
    const prefs = this.accountStore.getAccount(user.id)?.preferences;
    const voiceActor: VoiceActorId = isValidVoiceActor(req.voiceActor)
      ? req.voiceActor
      : (prefs?.voiceActor ?? 'Turki');

    const current = this.getRoomForSocket(socket.id);
    const mySeat = current?.seatBySocket.get(socket.id);
    if (current && current.state.roomId === roomId && mySeat !== undefined && !req.spectate) {
      this.broadcastAll(current);
      ack({ ok: true, roomId, seat: mySeat });
      return;
    }

    let ctx = this.rooms.get(roomId);
    if (!ctx) {
      if (req.spectate) {
        ack({ ok: false, error: 'لا توجد جلسة بهذا الكود' });
        return;
      }
      if (this.rooms.size >= config.maxTables) {
        ack({ ok: false, error: 'السيرفر ممتلئ حالياً، حاول بعد قليل' });
        return;
      }
      const players: Record<Seat, SeatPlayer> = {
        0: makeBot(0),
        1: makeBot(1),
        2: makeBot(2),
        3: makeBot(3),
      };
      const state = createMatchState(roomId, players, {
        ruleMode: req.settings.ruleMode ?? prefs?.defaultRuleMode ?? 'qayd',
        turnTimeoutSec: req.settings.turnTimeoutSec ?? prefs?.defaultTurnTimeoutSec ?? 15,
        targetScore: req.settings.targetScore ?? 152,
        enableDeckCut: false,
      });
      ctx = createTable({
        state,
        hostName: name,
        hostAvatarUrl: user.avatarUrl,
        isPrivate: req.isPrivate || req.password.length > 0,
        password: req.password || null,
        discordInstanceId: req.discordInstanceId,
      });
      this.rooms.set(roomId, ctx);
    } else if (ctx.password && this.seatOfUser(ctx, user.id) === undefined) {
      // A returning player keeps their seat without typing the password again.
      // Past the limit even the right password waits, or it could be found by trying them all.
      const allowed = this.passwordTries.take(`${roomId} ${user.id}`) && ctx.passwordTries.take();
      if (!allowed || req.password !== ctx.password) {
        const error = allowed ? 'كلمة المرور غير صحيحة' : 'محاولات كثيرة، انتظر قليلاً';
        ack({ ok: false, error, needsPassword: true });
        return;
      }
    }

    // One table per account: leave the others, but only now that this join is accepted
    if (current && (current !== ctx || mySeat !== undefined)) this.leave(socket, true);
    else if (current) this.stepOut(socket, current);
    if (!this.rooms.has(roomId)) {
      ack({ ok: false, error: 'لا توجد جلسة بهذا الكود' }); // it closed when they stood up to watch
      return;
    }
    if (!req.spectate) {
      for (const other of this.rooms.values()) {
        const held = other === ctx ? undefined : this.seatOfUser(other, user.id);
        if (held !== undefined) this.vacate(other, held, true);
      }
    }

    let seat = this.seatOfUser(ctx, user.id);
    if (seat === undefined && !req.spectate) {
      const isFree = (s: Seat) => ctx.state.players[s].isBot;
      const inMatch = ctx.state.phase !== 'waiting' && ctx.state.phase !== 'match_over';
      const left = inMatch ? ctx.leftSeats.get(user.id) : undefined;
      // They have seen that hand: a second seat would show them another one
      seat = left === undefined ? SEATS.find(isFree) : isFree(left) ? left : undefined;
    }
    ctx.emptySince = null;

    this.socketToRoom.set(socket.id, roomId);
    void socket.join(roomId);

    if (seat === undefined || req.spectate) {
      ctx.spectators.set(socket.id, { id: randomUUID(), name, avatarUrl: user.avatarUrl });
      this.pushSystemChat(ctx, `انضم ${name} كمشاهد`);
      this.broadcastAll(ctx);
      this.broadcastRoomList();
      ack({ ok: true, roomId, spectator: true });
      return;
    }

    ctx.state.players[seat] = {
      seat,
      id: user.id,
      name,
      avatarUrl: user.avatarUrl,
      voiceActor,
      isBot: false,
      connected: true,
    };
    ensureDistinctBotVoices(ctx);
    delete ctx.afkUntilBySeat[seat];
    // One connection per seat: an older tab stops receiving this hand
    this.dropSocket(ctx, ctx.socketBySeat[seat]);
    ctx.socketBySeat[seat] = socket.id;
    ctx.seatBySocket.set(socket.id, seat);

    this.pushSystemChat(ctx, `انضم ${name} إلى الجلسة`);
    if (req.soloBots && ctx.state.phase === 'waiting') startMatch(ctx.state, ctx.shuffle.rng);

    this.broadcastAll(ctx);
    this.broadcastRoomList();
    this.turns.resume(ctx);
    ack({ ok: true, roomId, seat });
  }

  leave(socket: Socket, explicitLeave: boolean): void {
    const ctx = this.getRoomForSocket(socket.id);
    if (!ctx) return;
    const seat = this.stepOut(socket, ctx);
    if (seat !== undefined) this.vacate(ctx, seat, explicitLeave);
    else this.afterLeaving(ctx);
  }

  /** Forgets a connection, and returns the seat it held. */
  private stepOut(socket: Socket, ctx: RoomContext): Seat | undefined {
    const seat = ctx.seatBySocket.get(socket.id);
    this.socketToRoom.delete(socket.id);
    void socket.leave(ctx.state.roomId);
    ctx.spectators.delete(socket.id);
    ctx.seatBySocket.delete(socket.id);
    if (seat !== undefined) delete ctx.socketBySeat[seat];
    return seat;
  }

  /** Sends a connection back to the lobby because its account now plays somewhere else. */
  private dropSocket(ctx: RoomContext, socketId: string | undefined): void {
    const socket = socketId ? this.io.sockets.sockets.get(socketId) : undefined;
    if (!socket) return;
    this.stepOut(socket, ctx);
    socket.emit('room:replaced');
  }

  /** A player left `seat` for good (a bot takes over), or lost the connection and may come back. */
  private vacate(ctx: RoomContext, seat: Seat, forGood: boolean): void {
    this.dropSocket(ctx, ctx.socketBySeat[seat]);
    const player = ctx.state.players[seat];
    if (ctx.state.phase === 'waiting' || forGood) {
      if (ctx.state.phase !== 'waiting') ctx.leftSeats.set(player.id, seat);
      ctx.state.players[seat] = makeBot(seat);
      delete ctx.afkUntilBySeat[seat];
      ctx.autoPlaySeats.delete(seat);
      ensureDistinctBotVoices(ctx);
      this.pushSystemChat(ctx, `غادر ${player.name} الجلسة`);
    } else {
      player.connected = false;
    }
    this.afterLeaving(ctx);
  }

  private afterLeaving(ctx: RoomContext): void {
    if (ctx.seatBySocket.size === 0 && ctx.spectators.size === 0) {
      ctx.emptySince ??= Date.now();
      if (countHumanPlayers(ctx) === 0) {
        this.remove(ctx);
        return;
      }
    }
    this.broadcastAll(ctx);
    this.broadcastRoomList();
    this.turns.resume(ctx);
  }

  private remove(ctx: RoomContext): void {
    this.turns.clearAllTimers(ctx);
    this.rooms.delete(ctx.state.roomId);
    this.tables.remove(ctx.state.roomId);
    this.broadcastRoomList();
  }

  recordStatsIfMatchOver(ctx: RoomContext): void {
    if (ctx.statsRecorded || ctx.state.phase !== 'match_over' || !ctx.state.winnerTeam) return;
    ctx.statsRecorded = true;
    // Short custom matches would be an easy way to farm wins
    if (ctx.state.settings.targetScore < 152) return;
    for (const s of SEATS) {
      const p = ctx.state.players[s];
      if (!p.isBot) this.accountStore.recordMatchResult(p.id, teamOf(s) === ctx.state.winnerTeam);
    }
  }

  // --- Sending ---

  pushSystemChat(ctx: RoomContext, text: string): void {
    ctx.chat = [
      ...ctx.chat.slice(-49),
      { id: `sys-${randomUUID()}`, senderName: 'النظام', text, isSystem: true, createdAt: Date.now() },
    ];
  }

  /** Everyone gets the list, so changes are collected and sent at most once a second. */
  broadcastRoomList(): void {
    this.roomListTimer ??= setTimeout(() => {
      this.roomListTimer = null;
      this.io.emit('rooms:updated', this.getPublicRooms());
    }, 1000).unref();
  }

  broadcastMeta(ctx: RoomContext): void {
    this.sendToRoom(ctx, false);
  }

  broadcastAll(ctx: RoomContext): void {
    this.sendToRoom(ctx, true);
  }

  /** After a move that may have ended the round or the match. */
  broadcastResult(ctx: RoomContext): void {
    this.recordStatsIfMatchOver(ctx);
    this.broadcastAll(ctx);
    this.broadcastRoomList();
  }

  private sendToRoom(ctx: RoomContext, withState: boolean): void {
    if (this.rooms.get(ctx.state.roomId) === ctx) this.tables.changed(ctx);
    const playerMeta = buildMeta(ctx, false);
    for (const [socketId, seat] of ctx.seatBySocket) {
      const sock = this.io.sockets.sockets.get(socketId);
      if (withState) sock?.emit('game:state', createClientView(ctx.state, seat));
      sock?.emit('room:meta', playerMeta);
    }
    if (ctx.spectators.size === 0) return;
    const specView = withState ? buildSpectatorView(ctx.state) : null;
    const specMeta = buildMeta(ctx, true);
    for (const socketId of ctx.spectators.keys()) {
      const sock = this.io.sockets.sockets.get(socketId);
      if (specView) sock?.emit('game:state', specView);
      sock?.emit('room:meta', specMeta);
    }
  }

  private removeEmptyRooms(): void {
    for (const ctx of this.rooms.values()) {
      if (ctx.emptySince !== null && Date.now() - ctx.emptySince > EMPTY_ROOM_MS) this.remove(ctx);
    }
  }
}
