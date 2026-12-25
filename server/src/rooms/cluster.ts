import type { OnlineError, Seat, WatchedGame } from '@kammelhom/engine';
import type { SessionUser } from '../auth/sessions.js';
import type { Ack } from '../net/listen.js';
import type { Bus } from '../net/bus.js';
import type { Connection } from '../net/connection.js';
import type { JoinRequest } from '../net/parse.js';
import type { StaffQuestion } from './staffActions.js';
import type { PublicRoomSummary } from './types.js';

/** People connected and tables open. */
export interface Counts {
  people: number;
  tables: number;
}

/**
 * Friends at one table can be connected to different servers. One server runs the table. The others
 * pass their player's messages to it and pass back what it sends to that player: their own view only.
 */
type Message = { from: string } & (
  | { type: 'lobby'; rooms: PublicRoomSummary[]; seats: [userId: string, roomId: string][]; counts?: Counts }
  | { type: 'seated'; userId: string; roomId: string; socketId: string }
  | { type: 'bye' }
  | { type: 'queue' }
  // From the admin page. Players never hear of these
  | { type: 'site' }
  | { type: 'ask'; call: number; question: StaffQuestion }
  /** To a server that follows the table. Null: it is gone. */
  | { type: 'watched'; roomId: string; seen: WatchedGame | null }
  | { type: 'user'; userId: string; event: string; data: unknown }
  // To the server that runs the table
  | { type: 'event'; socketId: string; user: SessionUser; event: string; payload: unknown; call?: number }
  | { type: 'gone'; socketId: string }
  // Back to the server that holds the connection
  | { type: 'answer'; call: number; result: unknown }
  | { type: 'emit'; socketId: string; event: string; args: unknown[] }
  | { type: 'drop'; socketId: string }
);
type Unsent<T = Message> = T extends unknown ? Omit<T, 'from'> : never;

/** What the cluster needs from the rooms of this server. */
export interface ClusterHost {
  connections: ReadonlyMap<string, Connection>;
  attach(guest: Connection): void;
  localRooms(): PublicRoomSummary[];
  localSeats(): [userId: string, roomId: string][];
  localCounts(): Counts;
  leaveOtherTables(userId: string, roomId: string, socketId: string): void;
  otherRoomsChanged(): void;
  queueChangedElsewhere(): void;
  siteChangedElsewhere(): void;
  /** Never null: that means no answer. */
  answerStaff(question: StaffQuestion): unknown;
  showWatched(roomId: string, seen: WatchedGame | null): void;
  /** The server that ran this player's table is gone: find the table again. */
  findAgain(socket: Connection, req: JoinRequest): void;
}

export type JoinResult = { ok: boolean; seat?: Seat; moved?: boolean; error?: string; code?: OnlineError };

const ANSWER_MS = 4000;

/** A player whose connection is on another server. */
class Guest implements Connection {
  connected = true;
  readonly data: { user: SessionUser };
  private handlers = new Map<string, ((...args: any[]) => void)[]>();

  constructor(
    readonly id: string,
    user: SessionUser,
    readonly server: string,
    private reply: (message: Unsent) => void,
    private onClosed: () => void
  ) {
    this.data = { user };
  }

  on(event: string, handler: (...args: any[]) => void): void {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
  }

  receive(event: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(event) ?? []) handler(...args);
  }

  emit(event: string, ...args: unknown[]): void {
    this.reply({ type: 'emit', socketId: this.id, event, args });
  }

  disconnect(): void {
    this.reply({ type: 'drop', socketId: this.id });
    this.close();
  }

  close(): void {
    if (!this.connected) return;
    this.connected = false;
    this.onClosed();
    this.receive('disconnect');
  }
}

export class Cluster {
  private others = new Map<
    string,
    { seenAt: number; rooms: PublicRoomSummary[]; seats: [string, string][]; counts?: Counts }
  >();
  private guests = new Map<string, Guest>();
  /** Connections of this server whose table runs elsewhere. */
  private routes = new Map<string, { server: string; req: JoinRequest }>();
  private joining = new Map<string, string>();
  private calls = new Map<number, (result: unknown) => void>();
  private nextCall = 1;
  private heartbeat: NodeJS.Timeout;

  constructor(
    readonly id: string,
    private bus: Bus,
    private leaseMs: number,
    private host: ClusterHost
  ) {
    bus.listen(id, (message) => this.receive(message as Message));
    this.heartbeat = setInterval(() => this.beat(), leaseMs / 3).unref();
  }

  private send(to: string, message: Unsent): void {
    this.bus.send(to, { ...message, from: this.id });
  }

  // --- Who else is there ---

  /** Tells the other servers which tables run here, and that this server is alive. */
  announce(): void {
    this.bus.sendAll({
      type: 'lobby',
      from: this.id,
      rooms: this.host.localRooms(),
      seats: this.host.localSeats(),
      counts: this.host.localCounts(),
    } satisfies Message);
  }

  private beat(): void {
    this.announce();
    for (const [id, other] of this.others) {
      if (Date.now() - other.seenAt > this.leaseMs) this.forget(id);
    }
  }

  private forget(server: string): void {
    this.others.delete(server);
    for (const guest of [...this.guests.values()]) if (guest.server === server) guest.close();
    for (const [socketId, route] of [...this.routes]) if (route.server === server) this.lostRoute(socketId);
    this.host.otherRoomsChanged();
  }

  otherCounts(): Counts[] {
    return [...this.others.values()].flatMap((o) => o.counts ?? []);
  }

  otherRooms(): PublicRoomSummary[] {
    return [...this.others.values()].flatMap((o) => o.rooms);
  }

  roomsOf(userId: string): string[] {
    return [...this.others.values()].flatMap((o) => o.seats.filter(([id]) => id === userId).map(([, roomId]) => roomId));
  }

  queueChanged(): void {
    this.bus.sendAll({ type: 'queue', from: this.id } satisfies Message);
  }

  siteChanged(): void {
    this.bus.sendAll({ type: 'site', from: this.id } satisfies Message);
  }

  /** Asks the other servers. `silent`: how many of them did not answer in time. */
  async askOthers<T>(question: StaffQuestion, waitMs: number): Promise<{ answers: T[]; silent: number }> {
    const all = await Promise.all(
      [...this.others.keys()].map(
        (server) => new Promise<unknown>((done) => this.send(server, { type: 'ask', call: this.expect(waitMs, done), question }))
      )
    );
    const answers = all.filter((a) => a !== null && a !== undefined) as T[];
    return { answers, silent: all.length - answers.length };
  }

  sendWatched(server: string, roomId: string, seen: WatchedGame | null): void {
    if (server === this.id) this.host.showWatched(roomId, seen);
    else this.send(server, { type: 'watched', roomId, seen });
  }

  /** Reaches a player wherever they are connected, at a table or not. */
  tellUser(userId: string, event: string, data: unknown): void {
    this.tellHere(userId, event, data);
    this.bus.sendAll({ type: 'user', from: this.id, userId, event, data } satisfies Message);
  }

  private tellHere(userId: string, event: string, data: unknown): void {
    for (const socket of this.host.connections.values()) {
      if (socket.data.user.id === userId && !this.isGuest(socket.id)) socket.emit(event, data);
    }
  }

  /** One table per account: the other servers free any seat this player still has. */
  seated(userId: string, roomId: string, socketId: string): void {
    this.bus.sendAll({ type: 'seated', from: this.id, userId, roomId, socketId } satisfies Message);
  }

  /** Connections of this server whose table runs on another one. */
  playingElsewhere(): Iterable<string> {
    return this.routes.keys();
  }

  /** The table of a connection that plays on another server. */
  roomOf(socketId: string): string | undefined {
    return this.routes.get(socketId)?.req.roomId;
  }

  isGuest(socketId: string): boolean {
    return this.guests.has(socketId);
  }

  // --- Players here, table elsewhere ---

  /** Asks `server` to seat this connection. No answer usually means that server just died. */
  join(server: string, socket: Connection, req: JoinRequest, waitMs: number): Promise<JoinResult | null> {
    this.joining.set(socket.id, server);
    return new Promise((resolve) => {
      this.call(server, socket, 'room:join', req, waitMs, (result) => {
        this.joining.delete(socket.id);
        const answer = result as JoinResult | null;
        if (answer?.ok) {
          if (!socket.connected) this.send(server, { type: 'gone', socketId: socket.id });
          else {
            if (this.routes.get(socket.id)?.server !== server) this.leaveRoute(socket, true);
            this.routes.set(socket.id, { server, req });
          }
        }
        resolve(answer);
      });
    });
  }

  /** Passes a message on if this connection's table runs elsewhere. */
  relay(socket: Connection, event: string, payload: unknown, ack: Ack | null): boolean {
    const route = this.routes.get(socket.id);
    if (!route) return false;
    if (ack) {
      const failed = { ok: false, error: 'تعذر الوصول إلى الجلسة، حاول بعد قليل' };
      this.call(route.server, socket, event, payload, ANSWER_MS, (result) => ack(result ?? failed));
    } else this.sendEvent(route.server, socket, event, payload);
    if (event === 'room:leave') this.leaveRoute(socket, false);
    return true;
  }

  leaveRoute(socket: Connection, forGood: boolean): void {
    const route = this.routes.get(socket.id);
    if (!route) return;
    this.routes.delete(socket.id);
    if (forGood) this.sendEvent(route.server, socket, 'room:leave', undefined);
    this.send(route.server, { type: 'gone', socketId: socket.id });
  }

  private lostRoute(socketId: string): void {
    const route = this.routes.get(socketId);
    this.routes.delete(socketId);
    const socket = this.host.connections.get(socketId);
    if (route && socket) this.host.findAgain(socket, route.req);
  }

  private sendEvent(to: string, socket: Connection, event: string, payload: unknown, call?: number): void {
    const { id: socketId, data } = socket;
    this.send(to, { type: 'event', socketId, user: data.user, event, payload, call });
  }

  private call(
    to: string,
    socket: Connection,
    event: string,
    payload: unknown,
    waitMs: number,
    done: (result: unknown) => void
  ): void {
    this.sendEvent(to, socket, event, payload, this.expect(waitMs, done));
  }

  /** The number of a new call. `done` gets the answer, or null if none came in time. */
  private expect(waitMs: number, done: (result: unknown) => void): number {
    const call = this.nextCall++;
    const finish = (result: unknown) => {
      if (!this.calls.delete(call)) return;
      clearTimeout(timer);
      done(result);
    };
    const timer = setTimeout(() => finish(null), waitMs);
    this.calls.set(call, finish);
    return call;
  }

  // --- Messages from other servers ---

  private receive(message: Message): void {
    const { from } = message;
    if (from === this.id) return;
    if (message.type === 'bye') return this.forget(from);
    const other = this.others.get(from) ?? { seenAt: 0, rooms: [], seats: [] };
    other.seenAt = Date.now();
    this.others.set(from, other);

    switch (message.type) {
      case 'lobby': {
        const changed = JSON.stringify(other.rooms) !== JSON.stringify(message.rooms);
        other.rooms = message.rooms;
        other.seats = message.seats;
        other.counts = message.counts;
        if (changed) this.host.otherRoomsChanged();
        return;
      }
      case 'queue':
        return this.host.queueChangedElsewhere();
      case 'site':
        return this.host.siteChangedElsewhere();
      case 'ask':
        return this.send(from, { type: 'answer', call: message.call, result: this.host.answerStaff(message.question) });
      case 'watched':
        return this.host.showWatched(message.roomId, message.seen);
      case 'user':
        return this.tellHere(message.userId, message.event, message.data);
      case 'seated':
        return this.host.leaveOtherTables(message.userId, message.roomId, message.socketId);
      case 'event': {
        const { call } = message;
        const answer = (result: unknown) => {
          if (call !== undefined) this.send(from, { type: 'answer', call, result });
        };
        this.guestFor(message.socketId, message.user, from).receive(message.event, message.payload, answer);
        return;
      }
      case 'gone':
        return this.guests.get(message.socketId)?.close();
      case 'answer':
        return this.calls.get(message.call)?.(message.result);
      case 'emit': {
        const { socketId, event, args } = message;
        const server = this.joining.get(socketId) ?? this.routes.get(socketId)?.server;
        const socket = this.host.connections.get(socketId);
        // A late message from a table this player already left must not reach them
        if (!socket || (server !== from && this.routes.get(socketId)?.server !== from)) return;
        if (event === 'room:replaced') this.leaveRoute(socket, false);
        socket.emit(event, ...args);
        return;
      }
      case 'drop':
        if (this.routes.get(message.socketId)?.server === from) this.lostRoute(message.socketId);
    }
  }

  private guestFor(socketId: string, user: SessionUser, server: string): Guest {
    let guest = this.guests.get(socketId);
    if (!guest) {
      const reply = (message: Unsent) => this.send(server, message);
      guest = new Guest(socketId, user, server, reply, () => this.guests.delete(socketId));
      this.guests.set(socketId, guest);
      this.host.attach(guest);
    }
    return guest;
  }

  /** Call after this server's tables were handed over: the others then pick them up at once. */
  close(): void {
    clearInterval(this.heartbeat);
    this.bus.sendAll({ type: 'bye', from: this.id } satisfies Message);
    this.bus.close();
  }
}
