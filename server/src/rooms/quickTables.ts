import { createMatchState, partnerOf, type Seat, type SeatPlayer, type PlaySettings } from '@kammelhom/engine';
import { config } from '../config.js';
import type { Quick } from '../ranked/quick.js';
import { QUICK } from '../ranked/quickState.js';
import { levelNear, QUICK_START, skillOfLevel, type Skill } from '../ranked/rating.js';
import { makeCharacter, SEATS } from './seats.js';
import type { SharedTables } from './sharedTables.js';
import { createTable } from './table.js';
import type { RoomContext } from './types.js';

/** What this needs from the rooms of the server. */
export interface QuickTableHost {
  readonly play: PlaySettings;
  readonly rooms: ReadonlyMap<string, RoomContext>;
  addRoom(ctx: RoomContext): void;
  adopt(ctx: RoomContext): void;
  /** Sends everyone at the table to the menu with this message, and closes it. */
  dismiss(ctx: RoomContext, message: string): void;
}

const WATCH_EVERY_MS = 1000;

/**
 * The seats of computers in a running quick match that a person may take now: only while the match is open, and
 * only between two rounds or before the first bid, when nobody has used the new cards.
 */
function seatsToTake({ quick, state, seatBySocket }: RoomContext): Seat[] {
  const isBetween =
    state.phase === 'round_over' ||
    state.phase === 'qayd_verdict' ||
    (state.phase === 'bidding_r1' && state.round?.bids.length === 0);
  const isOpen = Math.max(state.scoreUs, state.scoreThem) <= (state.settings.targetScore * 2) / 3;
  if (!quick || !isBetween || !isOpen || seatBySocket.size === 0) return [];
  return SEATS.filter((s) => state.players[s].isBot);
}

const closedTo = ({ state, leftSeats }: RoomContext): string[] => [
  ...leftSeats.keys(),
  ...SEATS.map((s) => state.players[s].id),
];

/** The seat for someone who joins a running match: of the computer nearest to their strength. */
export function seatToTake(ctx: RoomContext, userId: string, skill: Skill): Seat | undefined {
  if (closedTo(ctx).includes(userId)) return undefined;
  const gap = (s: Seat) => Math.abs((ctx.quick?.skills?.[s] ?? QUICK_START).mu - skill.mu);
  return seatsToTake(ctx).sort((a, b) => gap(a) - gap(b))[0];
}

/** Tables of quick play: a seat kept for each player, computers on the others. The match starts when all sit. */
export class QuickTables {
  private timer: NodeJS.Timeout;

  constructor(
    private host: QuickTableHost,
    private tables: SharedTables,
    private quick: Quick
  ) {
    this.timer = setInterval(() => this.watch(), WATCH_EVERY_MS).unref();
  }

  close(): void {
    clearInterval(this.timer);
  }

  async open(roomId: string, userIds: string[], known: Skill[] = []): Promise<boolean> {
    if (this.host.rooms.has(roomId)) return true;
    if (this.host.rooms.size >= config.maxTables) return false;
    if (!(await this.tables.reserve(roomId))) {
      // Another server made it. If that one is gone already, the table is continued here
      const found = await this.tables.take(roomId);
      if (found === 'missing' || 'busy' in found) return false;
      if (!this.host.rooms.has(roomId)) this.host.adopt(found);
      return true;
    }
    const player = (seat: Seat): SeatPlayer => ({ seat, id: userIds[seat], name: 'لاعب', isBot: false, connected: false });
    const players = { 0: player(0), 1: player(1), 2: player(2), 3: player(3) };
    const skills = userIds.map((_, i) => known[i] ?? QUICK_START);
    const usual = skills.reduce((sum, p) => sum + p.mu, 0) / skills.length;
    for (const s of SEATS.slice(userIds.length)) {
      // The weaker of two players gets the stronger partner
      const partner = skills[partnerOf(s)];
      const bot = makeCharacter(s, Object.values(players), levelNear(partner ? 2 * usual - partner.mu : usual));
      players[s] = bot;
      skills[s] = skillOfLevel(bot.level!);
    }
    const state = createMatchState(roomId, players, {
      ruleMode: 'qayd',
      turnTimeoutSec: this.host.play.turnSec,
      targetScore: 152,
      enableDeckCut: false,
    });
    const ctx = createTable({ state, hostName: '', isPrivate: true, password: null });
    ctx.quick = { openedAt: Date.now(), left: [], closing: false, skills };
    userIds.forEach((id, i) => (ctx.strength[id] = skills[i].mu));
    ctx.emptySince = Date.now();
    this.host.addRoom(ctx);
    await this.tables.open(ctx);
    return true;
  }

  private watch(): void {
    for (const ctx of [...this.host.rooms.values()]) {
      if (ctx.quick && Date.now() - ctx.quick.openedAt > QUICK.seatMs) void this.giveUp(ctx);
    }
    const open = [...this.host.rooms.values()].filter((ctx) => seatsToTake(ctx).length > 0);
    if (open.length === 0) return;
    const tables = open.map((ctx) => {
      const people = SEATS.filter((s) => !ctx.state.players[s].isBot);
      const mu = people.reduce<number>((sum, s) => sum + (ctx.quick!.skills?.[s] ?? QUICK_START).mu, 0) / people.length;
      return { roomId: ctx.state.roomId, mu, closedTo: closedTo(ctx) };
    });
    this.quick.offerSeats(tables).catch((err: Error) => console.error('[quick] no seats offered:', err.message));
  }

  /** One of the players is not there: the others go back to the queue. If it fails, `watch` tries again. */
  async giveUp(ctx: RoomContext): Promise<void> {
    const { quick, state } = ctx;
    const isCurrent = () => this.host.rooms.get(state.roomId) === ctx;
    if (!quick || quick.closing || state.phase !== 'waiting' || !isCurrent()) return;
    quick.closing = true;
    try {
      // A server that was frozen for a while may still think the table is here
      if (!(await this.tables.isMine(state.roomId))) return;
      const staying = SEATS.filter((s) => !state.players[s].isBot && !quick.left.includes(s));
      const idsOf = (seats: Seat[]) => seats.map((s) => state.players[s].id);
      await this.quick.putBack(
        state.roomId,
        idsOf(staying.filter((s) => ctx.socketBySeat[s])),
        idsOf(staying.filter((s) => !ctx.socketBySeat[s]))
      );
      if (isCurrent()) this.host.dismiss(ctx, 'واحد من اللاعبين ما دخل، رجعناك للبحث');
    } catch (err) {
      console.error('[quick] table not closed, trying again:', (err as Error).message);
    } finally {
      quick.closing = false;
    }
  }
}
