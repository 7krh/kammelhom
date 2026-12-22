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
import { MatchShuffle } from '../fair/shuffle.js';
import { createListener, type Ack } from '../net/listen.js';
import type { JoinRequest } from '../net/parse.js';
import { TokenBucket } from '../net/rateLimit.js';
import { AccountStore, isValidVoiceActor, type VoiceActorId } from '../store/accountStore.js';
import { registerGameHandlers } from './gameHandlers.js';
import { registerLobbyHandlers } from './lobbyHandlers.js';
import { countHumanPlayers, ensureDistinctBotVoices, makeBot, SEATS } from './seats.js';
import { RoomTurns, type RoomOutput } from './turns.js';
import type { PublicRoomSummary, RoomContext } from './types.js';
import { buildMeta, buildSpectatorView } from './views.js';

const MAX_ROOMS = 500;

/** Owns the open rooms: who sits where, joining, leaving and sending each player their own view. */
export class RoomManager implements RoomOutput {
  private rooms = new Map<string, RoomContext>();
  private socketToRoom = new Map<string, string>();
  readonly turns = new RoomTurns(this);

  constructor(
    private io: Server,
    readonly accountStore: AccountStore = new AccountStore()
  ) {
    setInterval(() => this.cleanupStaleRooms(), 10 * 60 * 1000).unref();
  }

  attachSocket(socket: Socket): void {
    const listen = createListener(socket);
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

  private generateUniqueRoomId(): string {
    for (let i = 0; i < 20; i++) {
      const code = String(randomInt(1000, 10_000));
      if (!this.rooms.has(code)) return code;
    }
    return String(randomInt(100_000, 1_000_000));
  }

  // --- Joining and leaving ---

  join(socket: Socket, req: JoinRequest, ack: Ack): void {
    const user = userOf(socket);
    const roomId = req.roomId || this.generateUniqueRoomId();
    const name = user.name || req.playerName || 'لاعب';
    const prefs = this.accountStore.getAccount(user.id)?.preferences;
    const voiceActor: VoiceActorId = isValidVoiceActor(req.voiceActor)
      ? req.voiceActor
      : (prefs?.voiceActor ?? 'Turki');

    // Leave any previous room cleanly first
    this.leave(socket, true);

    let ctx = this.rooms.get(roomId);
    if (!ctx) {
      if (this.rooms.size >= MAX_ROOMS) {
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
      ctx = {
        state,
        shuffle: new MatchShuffle(),
        hostName: name,
        hostAvatarUrl: user.avatarUrl,
        isPrivate: req.isPrivate || req.password.length > 0,
        password: req.password || null,
        passwordTries: new TokenBucket(10, 0.2),
        discordInstanceId: req.discordInstanceId,
        createdAt: Date.now(),
        statsRecorded: false,
        socketBySeat: {},
        seatBySocket: new Map(),
        spectators: new Map(),
        botTimer: null,
        turnTimer: null,
        trickRevealTimer: null,
        qaydTimer: null,
        sawaTimer: null,
        turnDeadlineAt: null,
        afkUntilBySeat: {},
        autoPlaySeats: new Set(),
        sawaTappedSeats: new Set(),
        trickReveal: null,
        chat: [],
        lastActivityAt: Date.now(),
      };
      this.rooms.set(roomId, ctx);
    } else if (ctx.password && this.seatOfUser(ctx, user.id) === undefined && req.password !== ctx.password) {
      // A returning player keeps their seat without typing the password again
      const error = ctx.passwordTries.take() ? 'كلمة المرور غير صحيحة' : 'محاولات كثيرة، انتظر قليلاً';
      ack({ ok: false, error, needsPassword: true });
      return;
    }

    let seat = this.seatOfUser(ctx, user.id);
    if (seat === undefined && !req.spectate) {
      seat = SEATS.find((s) => ctx.state.players[s].isBot);
    }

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
    ctx.socketBySeat[seat] = socket.id;
    ctx.seatBySocket.set(socket.id, seat);

    this.pushSystemChat(ctx, `انضم ${name} إلى الجلسة`);
    if (req.soloBots && ctx.state.phase === 'waiting') startMatch(ctx.state, ctx.shuffle.rng);

    this.broadcastAll(ctx);
    this.broadcastRoomList();
    this.turns.scheduleNextAction(ctx);
    ack({ ok: true, roomId, seat });
  }

  leave(socket: Socket, explicitLeave: boolean): void {
    const roomId = this.socketToRoom.get(socket.id);
    if (!roomId) return;
    this.socketToRoom.delete(socket.id);
    void socket.leave(roomId);

    const ctx = this.rooms.get(roomId);
    if (!ctx) return;

    if (ctx.spectators.delete(socket.id)) {
      this.broadcastAll(ctx);
      this.broadcastRoomList();
      return;
    }

    const seat = ctx.seatBySocket.get(socket.id);
    ctx.seatBySocket.delete(socket.id);
    if (seat === undefined || ctx.socketBySeat[seat] !== socket.id) return;

    const leavingName = ctx.state.players[seat].name;
    delete ctx.socketBySeat[seat];
    if (ctx.state.phase === 'waiting' || explicitLeave) {
      ctx.state.players[seat] = makeBot(seat);
      delete ctx.afkUntilBySeat[seat];
      ctx.autoPlaySeats.delete(seat);
      ensureDistinctBotVoices(ctx);
      this.pushSystemChat(ctx, `غادر ${leavingName} الجلسة`);
    } else {
      ctx.state.players[seat].connected = false;
    }

    // Clean up completely empty rooms immediately so ghost rooms vanish from the browser
    const nobodyHere = ctx.seatBySocket.size === 0 && ctx.spectators.size === 0;
    if (nobodyHere && (countHumanPlayers(ctx) === 0 || explicitLeave)) {
      this.turns.clearAllTimers(ctx);
      this.rooms.delete(roomId);
      this.broadcastRoomList();
      return;
    }

    this.broadcastAll(ctx);
    this.broadcastRoomList();
    this.turns.scheduleNextAction(ctx);
  }

  recordStatsIfMatchOver(ctx: RoomContext): void {
    if (ctx.statsRecorded || ctx.state.phase !== 'match_over' || !ctx.state.winnerTeam) return;
    ctx.statsRecorded = true;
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

  broadcastRoomList(): void {
    this.io.emit('rooms:updated', this.getPublicRooms());
  }

  broadcastMeta(ctx: RoomContext): void {
    this.sendToRoom(ctx, false);
  }

  broadcastAll(ctx: RoomContext): void {
    ctx.lastActivityAt = Date.now();
    this.sendToRoom(ctx, true);
  }

  /** After a move that may have ended the round or the match. */
  broadcastResult(ctx: RoomContext): void {
    this.recordStatsIfMatchOver(ctx);
    this.broadcastAll(ctx);
    this.broadcastRoomList();
  }

  private sendToRoom(ctx: RoomContext, withState: boolean): void {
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

  private cleanupStaleRooms(): void {
    const cutoff = Date.now() - 45 * 60 * 1000;
    let removed = false;
    for (const [roomId, ctx] of this.rooms) {
      if (ctx.seatBySocket.size === 0 && ctx.spectators.size === 0 && ctx.lastActivityAt < cutoff) {
        this.turns.clearAllTimers(ctx);
        this.rooms.delete(roomId);
        removed = true;
      }
    }
    if (removed) this.broadcastRoomList();
  }
}
