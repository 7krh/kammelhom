import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { inSeconds, update, type Db, type Item } from '../store/db.js';
import { Gateway } from './gateway.js';
import { LAUNCH_ACTIVITY, PLAY_BUTTON } from './play.js';
import type { CallDiscord } from './rest.js';

export const GREETER = {
  lookEveryMs: 10_000,
  leaseMs: 40_000,
  /** Between two welcomes. */
  gapMs: 4000,
  /** With more people than this joining in a minute it stays silent. */
  mostPerMinute: 10,
};
const DAY_MS = 24 * 60 * 60_000;
const IDENTIFIES_PER_DAY = 400;
/** GUILDS and GUILD_MESSAGES. Neither needs Discord's approval. */
const INTENTS = (1 << 0) | (1 << 9);
const USER_JOIN = 7;
const EPHEMERAL = 64;
/** All servers share it: only its holder listens to Discord. */
const LEASE = { pk: 'DISCORD', sk: 'GREETER' };

interface Role {
  id: string;
  name: string;
  permissions: string;
}

interface JoinMessage {
  id: string;
  type: number;
  channel_id: string;
  guild_id?: string;
  author: { id: string; bot?: boolean };
}

interface Press {
  id: string;
  token: string;
  application_id: string;
  guild_id?: string;
  data?: { custom_id?: string };
  member?: { user: { id: string }; roles: string[] };
}

const PINGS = [
  {
    customId: 'ping:play',
    label: 'نبّهني للعب · Play ping',
    isRole: (r: Role) => r.id === '1585100812865241138',
    on: 'تم، بننبّهك للعب · Play ping is on',
    off: 'تم، وقّفنا تنبيه اللعب · Play ping is off',
  },
  {
    customId: 'ping:update',
    label: 'نبّهني للتحديثات · Update ping',
    isRole: (r: Role) => r.name === 'Update ping',
    on: 'تم، بننبّهك للتحديثات · Update ping is on',
    off: 'تم، وقّفنا تنبيه التحديثات · Update ping is off',
  },
];
const FAILED = 'ما قدرنا نغيّرها الحين، جرّب بعدين · This cannot be changed right now, try later';

/** Without the path, because a button's path has its token in it. */
const reason = (err: unknown): string => (err as Error).message.replace(/ to [A-Z]+ \/.*$/s, '');

/** Welcomes new members of the game's Discord server, and gives or takes back the ping roles. */
export class Greeter {
  private readonly id = randomUUID();
  private readonly token: string;
  private readonly call: CallDiscord;
  private readonly db: Db;
  private readonly serverId: string;
  private gateway: Gateway | null = null;
  private timer?: NodeJS.Timeout;
  private pause?: NodeJS.Timeout;
  private isLooking = false;
  private isClosed = false;
  private hasFailed = false;
  private heldUntil = 0;
  private joins: number[] = [];
  private queue: JoinMessage[] = [];

  constructor({ token, call, db, serverId }: { token: string; call: CallDiscord; db: Db; serverId: string }) {
    this.token = token;
    this.call = call;
    this.db = db;
    this.serverId = serverId;
  }

  start(): void {
    this.timer ??= setInterval(() => void this.look(), GREETER.lookEveryMs);
    void this.look();
  }

  close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    clearInterval(this.timer);
    this.letGo();
    void this.giveBack();
  }

  /** Takes or renews the lease, and listens only while it is held. */
  private async look(): Promise<void> {
    if (this.heldUntil < Date.now()) this.letGo();
    if (this.isLooking) return;
    this.isLooking = true;
    try {
      const now = Date.now();
      const lease = await this.db.get<Item & { holder: string; until: number }>(LEASE);
      const isFree = !lease || lease.holder === this.id || lease.until <= now;
      const until = now + GREETER.leaseMs;
      const put = { ...LEASE, holder: this.id, until } as Item;
      const isHeld = isFree && (await this.db.write({ put, expect: lease?.v ?? 'new' }));
      this.hasFailed = false;
      if (this.isClosed) return void (isHeld && this.giveBack());
      if (!isHeld) return this.letGo();
      this.heldUntil = until;
      if (!this.gateway) {
        this.gateway = new Gateway({
          token: this.token,
          intents: INTENTS,
          mayIdentify: () => this.mayIdentify(),
          onEvent: (type, data) => this.onEvent(type, data),
          onFatal: () => this.close(),
        });
        this.gateway.open();
      }
    } catch (err) {
      if (!this.hasFailed) console.error('[discord] greeter lease:', (err as Error).message);
      this.hasFailed = true;
    } finally {
      this.isLooking = false;
    }
  }

  private letGo(): void {
    this.gateway?.close();
    this.gateway = null;
    clearTimeout(this.pause);
    this.pause = undefined;
    this.queue = [];
  }

  private async giveBack(): Promise<void> {
    try {
      const lease = await this.db.get<Item & { holder: string }>(LEASE);
      if (lease?.holder === this.id) await this.db.write({ remove: LEASE, expect: lease.v! });
    } catch {
      // It runs out by itself
    }
  }

  /** Counted for all servers together, so restarts cannot use them up either. */
  private async mayIdentify(): Promise<boolean> {
    const now = Date.now();
    const key = { pk: 'DISCORD', sk: `IDENTIFY#${new Date(now).toISOString().slice(0, 10)}` };
    const counted = await update<Item & { count: number }>(this.db, key, (c) =>
      c && c.count >= IDENTIFIES_PER_DAY ? null : { ...key, count: (c?.count ?? 0) + 1, ttl: inSeconds(now + 2 * DAY_MS) }
    );
    return counted !== null;
  }

  private onEvent(type: string, data: any): void {
    if (data?.guild_id !== this.serverId) return;
    if (type === 'MESSAGE_CREATE' && data.type === USER_JOIN && !data.author.bot) this.onJoin(data);
    if (type === 'INTERACTION_CREATE') {
      this.onPress(data).catch((err) => console.error('[discord] button:', reason(err)));
    }
  }

  private onJoin(message: JoinMessage): void {
    const now = Date.now();
    this.joins = [...this.joins.filter((at) => at > now - 60_000), now];
    if (this.joins.length > GREETER.mostPerMinute) {
      this.queue = [];
      return;
    }
    this.queue.push(message);
    this.welcomeNext();
  }

  private welcomeNext(): void {
    if (this.pause) return;
    const message = this.queue.shift();
    if (!message) return;
    this.pause = setTimeout(() => {
      this.pause = undefined;
      this.welcomeNext();
    }, GREETER.gapMs);
    this.welcome(message).catch((err) => console.error('[discord] welcome not sent:', reason(err)));
  }

  private async welcome({ id, channel_id, author }: JoinMessage): Promise<void> {
    const claim = { pk: 'DISCORD', sk: `WELCOME#${author.id}`, ttl: inSeconds(Date.now() + DAY_MS) };
    if (!(await this.db.write({ put: claim, expect: 'new' }))) return;

    const site = config.publicUrl.startsWith('https:') ? config.publicUrl : '';
    const roles = await this.pingRoles().catch(() => []);
    const buttons = [
      PLAY_BUTTON,
      ...PINGS.filter((p) => roles.some(p.isRole)).map((p) => ({
        type: 2,
        style: 2,
        label: p.label,
        custom_id: p.customId,
      })),
    ];
    await this.call('POST', `/channels/${channel_id}/messages`, {
      content: `يا هلا <@${author.id}>`,
      message_reference: { message_id: id, fail_if_not_exists: false },
      allowed_mentions: { users: [author.id], replied_user: false },
      embeds: [
        {
          color: 0xe3ac36,
          title: 'حيّاك في كمّلهم',
          description: [
            'بلوت مجاني هنا في ديسكورد، مع أصحابك أو ضد الكمبيوتر.',
            'اضغط «العب الحين» وابدأ أول جلسة.',
            '-# Welcome to Kammelhom: free Baloot right here in Discord, with friends or the computer.',
            '-# Press Play now to start your first game.',
          ].join('\n'),
          ...(site && { image: { url: `${site}/assets/discord/welcome.png` } }),
        },
      ],
      components: [{ type: 1, components: buttons }],
    });
  }

  /** Leaves out roles that allow more than every member may do: a button must never hand those out. */
  private async pingRoles(): Promise<Role[]> {
    const roles = await this.call<Role[]>('GET', `/guilds/${this.serverId}/roles`);
    const everyone = BigInt(roles.find((r) => r.id === this.serverId)?.permissions ?? 0);
    return roles.filter((r) => (BigInt(r.permissions) & ~everyone) === 0n);
  }

  private async onPress({ id, token, application_id, data, member }: Press): Promise<void> {
    if (data?.custom_id === PLAY_BUTTON.custom_id) {
      return this.call('POST', `/interactions/${id}/${token}/callback`, LAUNCH_ACTIVITY);
    }
    const ping = PINGS.find((p) => p.customId === data?.custom_id);
    if (!ping || !member) return;
    // First only "thinking", because the answer must start within 3 seconds
    await this.call('POST', `/interactions/${id}/${token}/callback`, { type: 5, data: { flags: EPHEMERAL } });
    let content = FAILED;
    try {
      const role = (await this.pingRoles()).find(ping.isRole);
      if (role) {
        const hasRole = member.roles.includes(role.id);
        const path = `/guilds/${this.serverId}/members/${member.user.id}/roles/${role.id}`;
        await this.call(hasRole ? 'DELETE' : 'PUT', path);
        content = hasRole ? ping.off : ping.on;
      }
    } catch (err) {
      console.warn('[discord] ping role not changed:', reason(err));
    }
    await this.call('PATCH', `/webhooks/${application_id}/${token}/messages/@original`, { content });
  }
}
