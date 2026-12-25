import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import {
  createClientView,
  createMatchState,
  partnerOf,
  startMatch,
  teamOf,
  type AdminHealth,
  type PlayMode,
  type PlaySettings,
  type Seat,
  type SeatPlayer,
  type WatchedGame,
} from '@kammelhom/engine';
import { PAUSED, Site } from '../admin/site.js';
import { isBanned, isMuted, userOf } from '../auth/sessions.js';
import { config } from '../config.js';
import type { Leagues } from '../leagues/leagues.js';
import { MemoryBus } from '../net/bus.js';
import type { Connection } from '../net/connection.js';
import { createLimits, createListener, type Ack } from '../net/listen.js';
import { parseJoin, type JoinRequest, type RoomsWanted } from '../net/parse.js';
import { KeyedBuckets } from '../net/rateLimit.js';
import type { QueueHost } from '../ranked/queue.js';
import { Quick, type QuickHost } from '../ranked/quick.js';
import { Ranked } from '../ranked/ranked.js';
import { QUICK_START, rate, type Skill } from '../ranked/rating.js';
import { type Accounts, isValidVoiceActor, type Profile, type VoiceActorId } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { MemoryQueueStore } from '../store/queueStore.js';
import { MemoryTableStore } from '../store/tableStore.js';
import type { SharedLink } from '../store/valkey.js';
import { Cluster, type ClusterHost, type Counts, type JoinResult } from './cluster.js';
import {
  cameBack,
  dropped,
  forgiveAbsence,
  isPlaying,
  isRanked,
  isQuickRoom,
  isRankedRoom,
  isReservedRoom,
  mustStay,
  noCardPlayed,
} from './contestRules.js';
import { Contests, type ContestHost, type LeagueTable } from './contests.js';
import { registerGameHandlers } from './gameHandlers.js';
import { registerLobbyHandlers } from './lobbyHandlers.js';
import { QuickTables, seatToTake, type QuickTableHost } from './quickTables.js';
import {
  countHumanPlayers,
  ensureDistinctBotVoices,
  keepHost,
  makeCharacter,
  makeOpenSeat,
  makeStandIn,
  openSeats,
  SEATS,
  seatOfUser,
} from './seats.js';
import { SharedTables } from './sharedTables.js';
import { FinishedGames } from '../games/finished.js';
import { noteRound } from '../games/replays.js';
import { answerStaff, kindOf, noteProgress, watched, type StaffQuestion } from './staffActions.js';
import { createTable } from './table.js';
import { RoomTurns, type RoomOutput } from './turns.js';
import type { PublicRoomSummary, RoomContext } from './types.js';
import { buildMeta, buildSpectatorView } from './views.js';
import { Watching } from './watching.js';

const MAX_SOCKETS_PER_ACCOUNT = 5;
/** Guest accounts cost nothing to make, so guests also share these per address. Generous: a phone company has few addresses. */
const MAX_GUEST_SOCKETS = 150;
const MAX_GUEST_TABLES = 60;
/** Everything else a player sends goes to the server that runs their table. */
const ANSWERED_HERE = new Set([
  'alive',
  'account:sync',
  'account:update_prefs',
  'rooms:list',
  'room:join',
  'queue:join',
  'queue:leave',
  'quick:join',
  'quick:leave',
]);
/** Eight of these: about 850 billion codes, far too many to find a private table by trying. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** No answer after this long: the server that ran the table is probably gone. */
const JOIN_ANSWER_MS = 1000;
/** The list of open tables goes to everyone in the menu, so it stays short. */
const LISTED_ROOMS = 30;
/** How long a table waits for its players to reconnect. */
const EMPTY_ROOM_MS = 5 * 60 * 1000;
/** How long the admin page waits for the other servers. */
const STAFF_ANSWER_MS = 1000;

/** A seat in a running quick match, for a player the queue sent there. */
interface TakenSeat {
  seat: Seat;
  skill: Skill;
}

const guestAddress = (socket: Connection): string | undefined =>
  userOf(socket).kind === 'guest' ? socket.data.address : undefined;

/** Owns the open rooms: who sits where, joining, leaving and sending each player their own view. */
export class RoomManager implements RoomOutput, ClusterHost, QueueHost, ContestHost, QuickHost, QuickTableHost {
  /** Players connected to this server, and players of this server's tables connected elsewhere. */
  readonly connections = new Map<string, Connection>();
  readonly rooms = new Map<string, RoomContext>();
  private socketToRoom = new Map<string, string>();
  /** The address of the guest who opened a table. */
  private openedFrom = new WeakMap<RoomContext, string>();
  private limits = createLimits();
  private passwordTries = new KeyedBuckets(5, 0.1);
  private roomListTimer: NodeJS.Timeout | null = null;
  private announceRooms = false;
  private sentRooms = '';
  /** What players in the menu asked for by name, and the last list only they got. */
  private wanted = new WeakMap<Connection, RoomsWanted & { sent?: string }>();
  private metaDue = new Set<RoomContext>();
  private tables: SharedTables;
  private cluster: Cluster;
  private releasing = new Map<string, Promise<void>>();
  private startedAt = Date.now();
  readonly site: Site;
  readonly games: FinishedGames;
  readonly ranked: Ranked;
  readonly contests: Contests;
  readonly quick: Quick;
  private quickTables: QuickTables;
  readonly turns = new RoomTurns(this);
  readonly watching = new Watching(
    (ctx) => watched(this, ctx),
    (server, roomId, seen) => this.cluster.sendWatched(server, roomId, seen)
  );

  constructor(
    private io: Server,
    readonly db: Db,
    readonly accounts: Accounts,
    readonly leagues: Leagues,
    shared: SharedLink = {
      tables: new MemoryTableStore(),
      queue: new MemoryQueueStore(),
      quick: new MemoryQueueStore(),
      bus: new MemoryBus().connect(),
    }
  ) {
    const serverId = randomUUID();
    this.tables = new SharedTables(shared.tables, serverId, config.tableLeaseMs, (ctx) => this.letGo(ctx));
    this.cluster = new Cluster(serverId, shared.bus, config.tableLeaseMs, this);
    this.site = new Site(db, () => this.showSite(), () => this.cluster.siteChanged());
    this.games = new FinishedGames(db);
    this.ranked = new Ranked(db, this.accounts, shared.queue, this);
    this.contests = new Contests(this, this.tables, this.ranked, accounts, leagues);
    this.quick = new Quick(shared.quick, this.ranked, this);
    this.quickTables = new QuickTables(this, this.tables, this.quick);
    setInterval(() => this.removeEmptyRooms(), 60 * 1000).unref();
  }

  attachSocket(socket: Connection): void {
    const userId = userOf(socket).id;
    const open = [...this.connections.values()].filter((s) => userOf(s).id === userId);
    const from = guestAddress(socket);
    const isCrowd = from && [...this.connections.values()].filter((s) => guestAddress(s) === from).length >= MAX_GUEST_SOCKETS;
    if (open.length >= MAX_SOCKETS_PER_ACCOUNT || isCrowd) socket.disconnect(true);
    else {
      this.attach(socket);
      socket.emit('site:notice', this.site.notice);
    }
  }

  attach(socket: Connection): void {
    this.connections.set(socket.id, socket);
    const listen = createListener(
      socket,
      this.limits,
      (event, raw, ack) => !this.isAnsweredHere(event, socket) && this.cluster.relay(socket, event, raw, ack)
    );
    registerLobbyHandlers(listen, socket, this);
    registerGameHandlers(listen, socket, this);
    socket.on('disconnect', () => {
      this.connections.delete(socket.id);
      this.quick.lost(socket);
      this.ranked.lost(socket);
      this.cluster.leaveRoute(socket, false);
      this.leave(socket, false);
    });
  }

  /** Mutes are known here first. */
  private isAnsweredHere(event: string, socket: Connection): boolean {
    return ANSWERED_HERE.has(event) || (event === 'chat:send' && isMuted(userOf(socket)));
  }

  // --- Lookups ---

  localCounts(): Counts {
    const people = this.localPlayers().map((s) => userOf(s).id);
    return { people: new Set(people).size, tables: this.rooms.size };
  }

  /** On all servers. */
  counts(): Counts {
    return [this.localCounts(), ...this.cluster.otherCounts()].reduce((a, b) => ({ people: a.people + b.people, tables: a.tables + b.tables }));
  }

  // --- The admin page ---

  health(): AdminHealth['servers'][number] {
    return { id: this.cluster.id.slice(0, 8), release: config.release, startedAt: this.startedAt, ...this.localCounts() };
  }

  answerStaff(question: StaffQuestion): unknown {
    return answerStaff(this, question);
  }

  /** The answers of all servers, this one first. */
  async askServers<T>(question: StaffQuestion): Promise<{ answers: T[]; silent: number }> {
    const { answers, silent } = await this.cluster.askOthers<T>(question, STAFF_ANSWER_MS);
    return { answers: [this.answerStaff(question) as T, ...answers], silent };
  }

  get serverId(): string {
    return this.cluster.id;
  }

  showWatched(roomId: string, seen: WatchedGame | null): void {
    this.watching.show(roomId, seen);
  }

  /** Staff changed the site somewhere else: every server reads it again. */
  async reloadSite(): Promise<void> {
    this.cluster.siteChanged();
    await this.site.load();
  }

  siteChangedElsewhere(): void {
    void this.site.load();
  }

  isPaused(mode: PlayMode): boolean {
    return this.site.isClosed(mode);
  }

  get play(): PlaySettings {
    return this.site.play;
  }

  countWaits(mode: 'ranked' | 'quick', ms: number[]): void {
    void this.accounts.days.add({ waits: { mode, ms } });
  }

  private showSite(): void {
    for (const socket of this.localPlayers()) socket.emit('site:notice', this.site.notice);
    this.queueChangedElsewhere();
  }

  getPublicRooms(): PublicRoomSummary[] {
    const elsewhere = this.cluster.otherRooms().filter((r) => !this.rooms.has(r.roomId));
    return [...this.localRooms(), ...elsewhere].sort((a, b) => b.createdAt - a.createdAt);
  }

  /** The tables worth showing to anyone: free seats first, without a password before with one, then the newest. */
  private shortList(all: PublicRoomSummary[]): PublicRoomSummary[] {
    const rank = (r: PublicRoomSummary) => (r.phase !== 'waiting' || r.openSeats === 0 ? 2 : r.hasPassword ? 1 : 0);
    return [...all].sort((a, b) => rank(a) - rank(b)).slice(0, LISTED_ROOMS);
  }

  /** The short list, and the tables of this player's voice channel and open season if they are not on it. */
  private withWanted(short: PublicRoomSummary[], all: PublicRoomSummary[], wanted: RoomsWanted): PublicRoomSummary[] {
    const { discordInstanceId, leagueId } = wanted;
    if (all.length === short.length || (!discordInstanceId && !leagueId)) return short;
    const listed = new Set(short);
    const missing = all.filter(
      (r) =>
        !listed.has(r) &&
        ((discordInstanceId && r.discordInstanceId === discordInstanceId) ||
          (leagueId && r.contest?.kind === 'league' && r.contest.leagueId === leagueId))
    );
    return missing.length ? [...short, ...missing] : short;
  }

  roomsFor(socket: Connection, wanted: RoomsWanted): PublicRoomSummary[] {
    const all = this.getPublicRooms();
    const short = this.shortList(all);
    const own = this.withWanted(short, all, wanted);
    this.wanted.set(socket, { ...wanted, sent: own === short ? undefined : JSON.stringify(own) });
    return own;
  }

  localRooms(): PublicRoomSummary[] {
    const list: PublicRoomSummary[] = [];
    for (const ctx of this.rooms.values()) {
      const humanCount = countHumanPlayers(ctx);
      if (ctx.seatBySocket.size === 0 && ctx.spectators.size === 0) continue;
      // Reachable only by people who were given the code
      if (ctx.isPrivate && ctx.contest?.kind !== 'league') continue;
      if (isRanked(ctx)) continue;
      list.push({
        roomId: ctx.state.roomId,
        hostName: ctx.hostName,
        hostAvatarUrl: ctx.hostAvatarUrl,
        playerCount: humanCount,
        openSeats: openSeats(ctx).length,
        maxPlayers: 4,
        spectatorCount: ctx.spectators.size,
        // Whether a round is on or just over makes no difference here, and would send the list again
        phase: ['waiting', 'match_over'].includes(ctx.state.phase) ? ctx.state.phase : 'playing',
        ruleMode: ctx.state.settings.ruleMode,
        turnTimeoutSec: ctx.state.settings.turnTimeoutSec,
        targetScore: ctx.state.settings.targetScore,
        isPrivate: ctx.isPrivate,
        hasPassword: Boolean(ctx.password),
        discordInstanceId: ctx.discordInstanceId,
        createdAt: ctx.createdAt,
        contest: ctx.contest ?? undefined,
      });
    }
    return list;
  }

  /** Who sits where in the matches of this server. */
  localSeats(): [userId: string, roomId: string][] {
    return [...this.rooms.values()]
      .filter((ctx) => ctx.state.phase !== 'match_over')
      .flatMap((ctx) =>
        SEATS.map((s) => ctx.state.players[s])
          .filter((p) => !p.isBot)
          .map((p): [string, string] => [p.id, ctx.state.roomId])
      );
  }

  findActiveRoomForUser(userId: string): string | null {
    const here = this.localSeats().filter(([id]) => id === userId);
    const rooms = [...here.map(([, roomId]) => roomId), ...this.cluster.roomsOf(userId)];
    // A friendly table can still be open in another tab when a ranked match starts
    return rooms.find(isRankedRoom) ?? rooms[0] ?? null;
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

  // --- Tables shared between servers ---

  private async newRoomCode(isPrivate: boolean): Promise<string> {
    const secretCode = () => Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    for (let i = 0; i < 20; i++) {
      const code = isPrivate ? secretCode() : String(randomInt(1000, 10_000));
      if (!this.rooms.has(code) && (await this.tables.reserve(code))) return code;
    }
    return isPrivate ? secretCode() : String(randomInt(100_000, 1_000_000));
  }

  /**
   * Finds the table: here, in the store because its server is gone, or on the server that runs it.
   * Returns the answer of that server, or 'here' to go on with the join on this one.
   */
  private async reach(socket: Connection, req: JoinRequest): Promise<'here' | JoinResult> {
    const { roomId } = req;
    // A crashed server keeps its tables until its lease ends
    const giveUpAt = Date.now() + config.tableLeaseMs + JOIN_ANSWER_MS;
    while (!this.rooms.has(roomId)) {
      if (this.cluster.isGuest(socket.id)) return { ok: false, moved: true }; // the asking server looks again
      const found = await this.tables.take(roomId);
      if (found === 'missing' || this.rooms.has(roomId)) return 'here';
      if (!('busy' in found)) {
        this.adopt(found);
        return 'here';
      }
      const answer = await this.cluster.join(found.busy, socket, req, JOIN_ANSWER_MS);
      if (answer && !answer.moved) return answer;
      if (Date.now() > giveUpAt) return { ok: false, error: 'تعذر الوصول إلى الجلسة، حاول بعد قليل' };
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return 'here';
  }

  adopt(ctx: RoomContext): void {
    ctx.emptySince = Date.now();
    if (isRanked(ctx) || ctx.quick || ctx.state.phase === 'waiting') forgiveAbsence(ctx);
    if (ctx.quick) Object.assign(ctx.quick, { openedAt: Date.now(), closing: false });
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
      this.connections.get(socketId)?.disconnect(true);
    }
    this.broadcastRoomList();
  }

  /** Its players reconnect, are told the table ended, and land in the lobby. */
  closeBroken(ctx: RoomContext, err: unknown): void {
    console.error('[table] closed after an error', err);
    this.tables.remove(ctx.state.roomId);
    this.watching.gone(ctx.state.roomId);
    this.letGo(ctx);
  }

  async handOver(): Promise<void> {
    this.site.close();
    this.contests.close();
    this.ranked.close();
    this.quick.close();
    this.quickTables.close();
    for (const ctx of this.rooms.values()) this.turns.clearAllTimers(ctx);
    await this.tables.handOver();
    this.cluster.close();
  }

  // --- Joining and leaving ---

  findAgain(socket: Connection, req: JoinRequest): void {
    void this.findAndJoin(socket, { ...req, rejoin: !req.spectate }, (res) => {
      if (!(res as JoinResult).ok) socket.disconnect(true); // the page reconnects and sorts it out
    });
  }

  leaveOtherTables(userId: string, roomId: string, socketId: string): void {
    for (const ctx of this.rooms.values()) {
      if (ctx.state.roomId === roomId) continue;
      const seat = seatOfUser(ctx, userId);
      if (seat === undefined || (isRanked(ctx) && isPlaying(ctx))) continue;
      const socket = this.connections.get(socketId);
      // The same connection moved on: it must not be sent back to the lobby
      if (socket && ctx.socketBySeat[seat] === socketId) this.stepOut(socket, ctx);
      this.vacate(ctx, seat, true);
    }
  }

  async findAndJoin(socket: Connection, asked: JoinRequest, ack: Ack): Promise<void> {
    try {
      const active = this.findActiveRoomForUser(userOf(socket).id);
      if (active && isRankedRoom(active) && active !== asked.roomId) {
        ack({ ok: false, code: 'IN_MATCH', error: 'لديك مباراة مصنفة لم تنته بعد' });
        return;
      }
      // Against the computer they may still play, and finish what they began
      if (isBanned(userOf(socket)) && !(asked.soloBots && !asked.roomId) && !(active && active === asked.roomId)) {
        ack({ ok: false, code: 'BANNED', error: 'حسابك موقوف عن اللعب مع الناس' });
        return;
      }
      // Friendly tables go on without the database, only with default settings
      const account = await this.accounts.get(userOf(socket).id).catch(() => null);
      const prefs = account?.preferences;
      const req: JoinRequest = {
        ...asked,
        roomId: asked.roomId || (await this.newRoomCode(asked.isPrivate)),
        voiceActor: isValidVoiceActor(asked.voiceActor) ? asked.voiceActor : prefs?.voiceActor,
      };
      const reached = await this.reach(socket, req);
      if (!socket.connected) return;
      if (reached !== 'here') {
        if (reached.ok) {
          this.leave(socket, true);
          this.leaveQuickPlay(socket, req.roomId);
        }
        ack(reached);
        return;
      }
      const ctx = this.rooms.get(req.roomId);
      const seatIsGone = !ctx || seatOfUser(ctx, userOf(socket).id) === undefined;
      const skill = ctx?.quick && seatIsGone ? await this.quick.invited(userOf(socket).id, req.roomId) : null;
      const ended = { ok: false, error: 'انتهت الجلسة أثناء انقطاع الاتصال' };
      if (req.rejoin && seatIsGone && !skill) {
        ack(ended);
        return;
      }
      const league = await this.contests.admit(userOf(socket).id, req);
      if (league && 'ok' in league) {
        ack(league);
        return;
      }
      if (!socket.connected) return;
      const seat = skill ? seatToTake(ctx!, userOf(socket).id, skill) : undefined;
      if (req.rejoin && skill && seat === undefined) {
        ack(ended);
        return;
      }
      this.join(socket, req, ack, account, league, seat === undefined ? null : { seat, skill: skill! });
      if (this.getRoomForSocket(socket.id)?.state.roomId === req.roomId) {
        this.cluster.leaveRoute(socket, true);
        this.leaveQuickPlay(socket, req.roomId);
      }
    } catch (err) {
      console.error('[socket] room:join failed', err);
      ack({ ok: false, error: 'حدث خطأ غير متوقع' });
    }
  }

  /** Whoever sits down or watches anywhere stops looking for a quick match. */
  private leaveQuickPlay(socket: Connection, roomId: string): void {
    // For a player of another server, that server does it
    if (isQuickRoom(roomId) || this.cluster.isGuest(socket.id)) return;
    this.quick.leave(userOf(socket).id).catch((err: Error) => console.error('[quick]', err.message));
  }

  private join(
    socket: Connection,
    req: JoinRequest,
    ack: Ack,
    account: Profile | null,
    league: LeagueTable | null,
    taken: TakenSeat | null
  ): void {
    const user = userOf(socket);
    const prefs = account?.preferences;
    const { roomId } = req;
    const name = user.name || req.playerName || 'لاعب';
    const voiceActor: VoiceActorId = isValidVoiceActor(req.voiceActor)
      ? req.voiceActor
      : 'voice-1';

    const current = this.getRoomForSocket(socket.id);
    const mySeat = current?.seatBySocket.get(socket.id);
    if (current && current.state.roomId === roomId && mySeat !== undefined && !req.spectate) {
      this.broadcastAll(current);
      ack({ ok: true, roomId, seat: mySeat });
      return;
    }

    let ctx = this.rooms.get(roomId);
    if (ctx?.quick?.closing) {
      ack({ ok: false, error: 'لا توجد جلسة بهذا الكود' });
      return;
    }
    if (ctx?.removed.includes(user.id)) {
      ack({ ok: false, code: 'NOT_ALLOWED', error: 'صاحب الجلسة أخرجك منها' });
      return;
    }
    const playsBots = !ctx && req.soloBots && !league;
    if (!ctx) {
      if (req.spectate || !req.mayOpen || isReservedRoom(roomId)) {
        ack({ ok: false, error: 'لا توجد جلسة بهذا الكود' });
        return;
      }
      if (this.isPaused('friends') && !playsBots) {
        ack(PAUSED);
        return;
      }
      if (this.rooms.size >= config.maxTables) {
        ack({ ok: false, error: 'السيرفر ممتلئ حالياً، حاول بعد قليل' });
        return;
      }
      const from = guestAddress(socket);
      if (from && [...this.rooms.values()].filter((r) => this.openedFrom.get(r) === from).length >= MAX_GUEST_TABLES) {
        ack({ ok: false, error: 'جلسات كثيرة من شبكتك، سجّل دخولك أو حاول بعد قليل' });
        return;
      }
      const players: Record<Seat, SeatPlayer> = { 0: makeOpenSeat(0), 1: makeOpenSeat(1), 2: makeOpenSeat(2), 3: makeOpenSeat(3) };
      if (playsBots) for (const s of SEATS) players[s] = makeCharacter(s, Object.values(players));
      const state = createMatchState(roomId, players, {
        ruleMode: req.settings.ruleMode ?? prefs?.defaultRuleMode ?? 'qayd',
        turnTimeoutSec: req.settings.turnTimeoutSec ?? prefs?.defaultTurnTimeoutSec ?? 15,
        targetScore: req.settings.targetScore ?? 152,
        enableDeckCut: false,
        ...league?.rules,
      });
      ctx = createTable({
        state,
        hostName: name,
        hostAvatarUrl: user.avatarUrl,
        isPrivate: Boolean(league || playsBots) || req.isPrivate,
        password: league ? null : req.password || null,
        discordInstanceId: req.discordInstanceId,
        contest: league && { kind: 'league', leagueId: league.leagueId, name: league.name },
      });
      this.rooms.set(roomId, ctx);
      if (from) this.openedFrom.set(ctx, from);
    } else if (ctx.password && seatOfUser(ctx, user.id) === undefined) {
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
    if (!req.spectate) this.leaveOtherTables(user.id, roomId, socket.id);

    let seat = seatOfUser(ctx, user.id);
    if (seat === undefined && !req.spectate) {
      // Before the match, a bot sits where the host wants one
      const isRoom = ctx.state.phase === 'waiting' && !playsBots;
      const isFree = (s: Seat) => ctx.state.players[s][isRoom ? 'open' : 'isBot'] === true;
      const inMatch = ctx.state.phase !== 'waiting' && ctx.state.phase !== 'match_over';
      const left = inMatch ? ctx.leftSeats.get(user.id) : undefined;
      if (ctx.quick && inMatch) seat = taken?.seat;
      // They have seen that hand: a second seat would show them another one
      else seat = left === undefined ? SEATS.find(isFree) : isFree(left) ? left : undefined;
    }
    ctx.emptySince = null;

    this.socketToRoom.set(socket.id, roomId);

    if (seat === undefined || req.spectate) {
      ctx.spectators.set(socket.id, { id: randomUUID(), name, avatarUrl: user.avatarUrl });
      this.pushSystemChat(ctx, `انضم ${name} كمشاهد`);
      this.broadcastAll(ctx);
      this.broadcastRoomList();
      ack({ ok: true, roomId, spectator: true });
      return;
    }

    if (isRanked(ctx)) cameBack(ctx, seat);
    else delete ctx.away[seat];
    ctx.state.players[seat] = {
      seat,
      id: user.id,
      name: isRanked(ctx) ? ctx.state.players[seat].name : name,
      avatarUrl: user.avatarUrl,
      voiceActor,
      isBot: false,
      connected: true,
    };
    if (taken && ctx.quick) {
      if (ctx.quick.skills) ctx.quick.skills[seat] = taken.skill;
      if (ctx.state.history.length > 0) (ctx.quick.late ??= []).push(user.id);
    }
    const known = taken?.skill ?? account?.quickSkill;
    if (known) ctx.strength[user.id] ??= known.mu;
    keepHost(ctx);
    ensureDistinctBotVoices(ctx);
    delete ctx.afkUntilBySeat[seat];
    // One connection per seat: an older tab stops receiving this hand
    this.dropSocket(ctx, ctx.socketBySeat[seat]);
    ctx.socketBySeat[seat] = socket.id;
    ctx.seatBySocket.set(socket.id, seat);
    this.cluster.seated(user.id, roomId, socket.id);

    this.pushSystemChat(ctx, `انضم ${name} إلى الجلسة`);
    const allSit = SEATS.every((s) => ctx.state.players[s].isBot || ctx.socketBySeat[s]);
    if (playsBots || (ctx.quick && ctx.state.phase === 'waiting' && allSit)) {
      startMatch(ctx.state, ctx.shuffle.rng);
      this.countStart(ctx);
    }

    this.broadcastAll(ctx);
    this.broadcastRoomList();
    this.turns.resume(ctx);
    ack({ ok: true, roomId, seat });
  }

  leave(socket: Connection, explicitLeave: boolean): void {
    const ctx = this.getRoomForSocket(socket.id);
    if (!ctx) return;
    const seat = this.stepOut(socket, ctx);
    if (seat !== undefined) this.vacate(ctx, seat, explicitLeave);
    else this.afterLeaving(ctx);
  }

  /** Forgets a connection, and returns the seat it held. */
  private stepOut(socket: Connection, ctx: RoomContext): Seat | undefined {
    const seat = ctx.seatBySocket.get(socket.id);
    this.socketToRoom.delete(socket.id);
    ctx.spectators.delete(socket.id);
    ctx.seatBySocket.delete(socket.id);
    if (seat !== undefined) delete ctx.socketBySeat[seat];
    return seat;
  }

  /** Sends a connection back to the lobby: with the reason, or because its account now plays somewhere else. */
  private dropSocket(ctx: RoomContext, socketId: string | undefined, reason?: string): void {
    const socket = socketId ? this.connections.get(socketId) : undefined;
    if (!socket) return;
    this.stepOut(socket, ctx);
    socket.emit('room:replaced', ...(reason ? [{ error: reason }] : []));
  }

  /** Staff take a player out: the same as leaving, but they are told. */
  putOut(ctx: RoomContext, seat: Seat, message: string): void {
    this.dropSocket(ctx, ctx.socketBySeat[seat], message);
    this.vacate(ctx, seat, true);
  }

  dismiss(ctx: RoomContext, message: string): void {
    for (const id of [...ctx.seatBySocket.keys(), ...ctx.spectators.keys()]) this.dropSocket(ctx, id, message);
    this.remove(ctx);
  }

  /** The host empties a seat or puts a bot there. A player on it goes to the menu and may not come back. */
  setSeat(ctx: RoomContext, seat: Seat, to: 'open' | 'bot'): void {
    const player = ctx.state.players[seat];
    if (!player.isBot) {
      ctx.removed.push(player.id);
      this.dropSocket(ctx, ctx.socketBySeat[seat], 'صاحب الجلسة أخرجك منها');
      this.pushSystemChat(ctx, `غادر ${player.name} الجلسة`);
    }
    delete ctx.away[seat];
    ctx.state.players[seat] = to === 'bot' ? makeCharacter(seat, Object.values(ctx.state.players)) : makeOpenSeat(seat);
    ensureDistinctBotVoices(ctx);
    this.broadcastAll(ctx);
    this.broadcastRoomList();
  }

  /** A player left `seat` for good (a bot takes over), or lost the connection and may come back. */
  vacate(ctx: RoomContext, seat: Seat, forGood: boolean): void {
    this.dropSocket(ctx, ctx.socketBySeat[seat]);
    if (ctx.quick && ctx.state.phase === 'waiting') {
      if (forGood) ctx.quick.left.push(seat);
      void this.quickTables.giveUp(ctx);
      return;
    }
    const player = ctx.state.players[seat];
    if (forGood) {
      // Leaving a ranked table after the match is no leaving
      const counts = isRanked(ctx) ? isPlaying(ctx) : ctx.state.phase !== 'waiting';
      if (counts) ctx.leftSeats.set(player.id, seat);
      if (counts && ctx.contest?.kind === 'ranked') this.release(player.id, ctx.contest.matchId);
      if (ctx.quick && isPlaying(ctx)) this.recordFriendly(ctx, seat, player.id, false, true);
      ctx.state.players[seat] =
        ctx.state.phase === 'waiting'
          ? makeOpenSeat(seat)
          : makeStandIn(ctx, seat);
      delete ctx.afkUntilBySeat[seat];
      ctx.autoPlaySeats.delete(seat);
      if (!isRanked(ctx)) delete ctx.away[seat];
      keepHost(ctx);
      ensureDistinctBotVoices(ctx);
      this.pushSystemChat(ctx, `غادر ${player.name} الجلسة`);
    } else {
      player.connected = false;
      if (isRanked(ctx) || ctx.quick || ctx.state.phase === 'waiting') dropped(ctx, seat);
    }
    // Nothing was played yet, or nobody is left to play it
    const isPointless = noCardPlayed(ctx) || countHumanPlayers(ctx) === 0;
    if (forGood && isRanked(ctx) && isPlaying(ctx) && isPointless) this.endWithoutWinner(ctx);
    this.afterLeaving(ctx);
  }

  private release(userId: string, matchId: string): void {
    const done = this.ranked.matches
      .release(userId, matchId)
      .catch((err: Error) => console.error('[ranked]', err.message))
      .finally(() => this.releasing.delete(userId));
    this.releasing.set(userId, done);
  }

  /** After leaving a ranked match: when the player may look for the next one. */
  released(userId: string): Promise<void> | undefined {
    return this.releasing.get(userId);
  }

  private afterLeaving(ctx: RoomContext): void {
    if (ctx.seatBySocket.size === 0 && ctx.spectators.size === 0) {
      ctx.emptySince ??= Date.now();
      if (countHumanPlayers(ctx) === 0 && !mustStay(ctx)) {
        this.remove(ctx);
        return;
      }
    }
    this.broadcastAll(ctx);
    this.broadcastRoomList();
    this.turns.resume(ctx);
  }

  private remove(ctx: RoomContext): void {
    if (isPlaying(ctx)) this.games.record(ctx); // everybody left
    this.turns.clearAllTimers(ctx);
    this.rooms.delete(ctx.state.roomId);
    this.tables.remove(ctx.state.roomId);
    this.watching.gone(ctx.state.roomId);
    this.broadcastRoomList();
  }

  // --- Matches that count for something ---

  queueChanged(): void {
    this.cluster.queueChanged();
  }

  queueChangedElsewhere(): void {
    this.ranked.queueChanged();
    this.quick.look();
  }

  localPlayers(): Connection[] {
    return [...this.connections.values()].filter((s) => !this.cluster.isGuest(s.id));
  }

  openRankedTable(matchId: string): Promise<boolean> {
    return this.contests.openRankedTable(matchId);
  }

  openQuickTable(roomId: string, userIds: string[], skills: Skill[]): Promise<boolean> {
    return this.quickTables.open(roomId, userIds, skills);
  }

  async quickSkill(userId: string): Promise<Skill | undefined> {
    return (await this.accounts.get(userId))?.quickSkill;
  }

  dropQuickTable(roomId: string): void {
    const ctx = this.rooms.get(roomId);
    if (ctx?.state.phase === 'waiting') this.remove(ctx);
  }

  isAt(socket: Connection, roomId: string): boolean {
    return (this.socketToRoom.get(socket.id) ?? this.cluster.roomOf(socket.id)) === roomId;
  }

  takeSeat(socket: Connection, roomId: string, playerName: string): Promise<JoinResult> {
    const req = parseJoin({ roomId, playerName, rejoin: true })!;
    return new Promise((resolve) => {
      // No answer when the connection closed meanwhile
      void this.findAndJoin(socket, req, (res) => resolve(res as JoinResult)).then(() => resolve({ ok: false }));
    });
  }

  tellUser(userId: string, event: string, data: unknown): void {
    this.cluster.tellUser(userId, event, data);
  }

  addRoom(ctx: RoomContext): void {
    this.rooms.set(ctx.state.roomId, ctx);
    this.broadcastRoomList();
  }

  /** The match is void. Only those who left on their own lose. */
  endWithoutWinner(ctx: RoomContext): void {
    this.turns.clearAllTimers(ctx);
    ctx.trickReveal = null;
    ctx.state.phase = 'match_over';
    ctx.state.winnerTeam = null;
    this.broadcastResult(ctx);
  }

  countStart(ctx: RoomContext): void {
    ctx.startedAt = Date.now();
    const people = SEATS.map((s) => ctx.state.players[s]).filter((p) => !p.isBot);
    void this.accounts.countStart(kindOf(ctx), people.map((p) => p.id));
  }

  recordStatsIfMatchOver(ctx: RoomContext): void {
    this.contests.recordIfOver(ctx);
    if (ctx.state.phase === 'match_over') this.games.record(ctx);
    if (ctx.statsRecorded || ctx.state.phase !== 'match_over' || !ctx.state.winnerTeam) return;
    ctx.statsRecorded = true;
    void this.accounts.days.add({ finished: 1 });
    if (isRanked(ctx)) return;
    // Short custom matches would be an easy way to farm wins
    if (ctx.state.settings.targetScore < 152) return;
    for (const s of SEATS) {
      const p = ctx.state.players[s];
      const won = teamOf(s) === ctx.state.winnerTeam;
      // Whoever was left alone by their partner, or joined after the first round, does not pay for it
      const isSpared =
        ctx.quick !== null && ([...ctx.leftSeats.values()].includes(partnerOf(s)) || ctx.quick.late?.includes(p.id));
      if (!p.isBot && (won || !isSpared)) this.recordFriendly(ctx, s, p.id, won);
    }
  }

  private recordFriendly(ctx: RoomContext, seat: Seat, userId: string, won: boolean, left = false): void {
    const skills = ctx.quick?.skills;
    const of = (n: number) => skills![(seat + n) % 4];
    this.accounts
      .recordCasual(userId, won, {
        left,
        rate: skills && ((before) => rate(before ?? QUICK_START, of(2), [of(1), of(3)], won)),
      })
      .catch((err: Error) => console.error('[accounts] result not saved:', err.message));
  }

  // --- Sending ---

  pushSystemChat(ctx: RoomContext, text: string): void {
    ctx.chat = [
      ...ctx.chat.slice(-49),
      { id: `sys-${randomUUID()}`, senderName: 'النظام', text, isSystem: true, createdAt: Date.now() },
    ];
  }

  /** The list is long, so it goes only to players in the lobby, at most once a second, if it changed. */
  broadcastRoomList(): void {
    this.announceRooms = true;
    this.otherRoomsChanged();
  }

  otherRoomsChanged(): void {
    this.roomListTimer ??= setTimeout(() => {
      this.roomListTimer = null;
      if (this.announceRooms) this.cluster.announce();
      this.announceRooms = false;
      const all = this.getPublicRooms();
      const short = this.shortList(all);
      const notShared = new Set([...this.socketToRoom.keys(), ...this.cluster.playingElsewhere()]);
      for (const [id, socket] of this.connections) {
        const wanted = this.wanted.get(socket);
        if (!wanted || notShared.has(id)) continue;
        const own = this.withWanted(short, all, wanted);
        if (own === short && wanted.sent === undefined) continue;
        notShared.add(id);
        const text = JSON.stringify(own);
        if (text !== wanted.sent) socket.emit('rooms:updated', own);
        wanted.sent = own === short ? undefined : text;
      }
      const text = JSON.stringify(short);
      if (text === this.sentRooms) return;
      this.sentRooms = text;
      this.io.except([...notShared]).emit('rooms:updated', short);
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
    noteProgress(ctx);
    noteRound(ctx);
    this.games.film(ctx);
    if (this.rooms.get(ctx.state.roomId) === ctx) {
      this.tables.changed(ctx);
      this.turns.keepMoving(ctx);
    }
    if (withState) {
      for (const [socketId, seat] of ctx.seatBySocket) {
        this.connections.get(socketId)?.emit('game:state', createClientView(ctx.state, seat));
      }
      const specView = ctx.spectators.size > 0 ? buildSpectatorView(ctx.state) : null;
      for (const socketId of ctx.spectators.keys()) {
        this.connections.get(socketId)?.emit('game:state', specView);
      }
    }
    if (this.metaDue.has(ctx)) return;
    // A move changes it twice (the card, then the next clock): it is sent once, right after both
    this.metaDue.add(ctx);
    queueMicrotask(() => {
      this.metaDue.delete(ctx);
      if (this.rooms.get(ctx.state.roomId) === ctx) this.watching.changed(ctx);
      const playerMeta = buildMeta(ctx, false);
      for (const id of ctx.seatBySocket.keys()) this.connections.get(id)?.emit('room:meta', playerMeta);
      if (ctx.spectators.size === 0) return;
      const specMeta = buildMeta(ctx, true);
      for (const id of ctx.spectators.keys()) this.connections.get(id)?.emit('room:meta', specMeta);
    });
  }

  private removeEmptyRooms(): void {
    for (const ctx of this.rooms.values()) {
      if (mustStay(ctx)) continue;
      if (ctx.emptySince !== null && Date.now() - ctx.emptySince > EMPTY_ROOM_MS) this.remove(ctx);
    }
  }
}
