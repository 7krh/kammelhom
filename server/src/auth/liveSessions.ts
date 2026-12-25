import type { Server } from 'socket.io';
import type { Bus } from '../net/bus.js';
import type { Accounts } from '../store/accounts.js';
import { isSignedIn, sessionUser, userOf, type SessionUser } from './sessions.js';

interface AccountMessage {
  type: 'account';
  userId: string;
  /** Start of the one session that ended. */
  ended?: number;
  /** The one session that goes on when the others end, with its new start. */
  kept?: Kept;
}
interface Kept {
  from: number;
  to: number;
}
const isAccountMessage = (m: unknown): m is AccountMessage => (m as { type?: unknown } | null)?.type === 'account';

/** The bus can lose a message, so open connections are also checked from time to time. */
const CHECK_MS = 5 * 60_000;

/** Keeps open connections in step with their accounts, on every server. */
export class LiveSessions {
  private timer = setInterval(() => void this.checkAll(), CHECK_MS).unref();
  /** The bus for everyone else: messages about accounts stop here. */
  readonly bus: Bus;
  /** For connections that are not players, such as the admin page. */
  onCheck: (userId: string) => void = () => {};

  constructor(private io: Server, private fullBus: Bus, private accounts: Accounts) {
    this.bus = {
      listen: (id, receive) =>
        fullBus.listen(id, (message) => {
          if (isAccountMessage(message)) void this.check(message.userId, message.ended, message.kept);
          else receive(message);
        }),
      send: (id, message) => fullBus.send(id, message),
      sendAll: (message) => fullBus.sendAll(message),
      close: () => fullBus.close(),
    };
  }

  /** The account changed: new name, new sign-in, or its sessions (or the one from `ended`) are over. */
  async changed(userId: string, ended?: number, kept?: Kept): Promise<void> {
    this.fullBus.sendAll({ type: 'account', userId, ended, kept } satisfies AccountMessage);
    await this.check(userId, ended, kept); // also when the bus is down
  }

  private async check(userId: string, ended?: number, kept?: Kept): Promise<void> {
    this.onCheck(userId);
    const sockets = [...this.io.sockets.sockets.values()].filter((s) => userOf(s).id === userId);
    if (sockets.length === 0) return;
    try {
      const profile = await this.accounts.get(userId);
      for (const socket of sockets) {
        if (kept && socket.data.startedAt === kept.from) socket.data.startedAt = kept.to;
        const { startedAt, endsAt = Infinity, user } = socket.data as { startedAt: number; endsAt?: number; user: SessionUser };
        if (startedAt !== ended && endsAt > Date.now() && isSignedIn(profile, startedAt)) {
          Object.assign(user, sessionUser(profile));
        } else {
          socket.emit('session:ended', {});
          socket.disconnect(true);
        }
      }
    } catch (err) {
      console.error('[session] could not check open connections:', (err as Error).message);
    }
  }

  private async checkAll(): Promise<void> {
    const userIds = new Set([...this.io.sockets.sockets.values()].map((s) => userOf(s).id));
    for (const userId of userIds) await this.check(userId);
  }

  close(): void {
    clearInterval(this.timer);
  }
}
