import type { AdminPlayer, AdminPlayers, PlayerFilter, PlayerSort } from '@kammelhom/engine';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { OnlineAnswer } from '../rooms/staffActions.js';
import type { Accounts } from '../store/accounts.js';
import { playerView } from './players.js';

const PAGE = 50;
/** Reading more would take long. The game would then need lists of its own for this page. */
const MOST = 5000;
const FRESH_MS = 15_000;

const running = (until: number | undefined): boolean => (until ?? 0) > Date.now();
const SHOWN: Record<PlayerFilter, (p: AdminPlayer) => boolean> = {
  all: () => true,
  online: (p) => p.online === true,
  members: (p) => !p.guest,
  guests: (p) => p.guest,
  banned: (p) => running(p.bannedUntil),
  muted: (p) => running(p.mutedUntil),
  warned: (p) => p.warnings !== undefined,
  followed: (p) => p.followed === true,
  team: (p) => p.role !== undefined,
};
const ORDER: Record<PlayerSort, (a: AdminPlayer, b: AdminPlayer) => number> = {
  seen: (a, b) => Number(b.online ?? 0) - Number(a.online ?? 0) || b.lastSeenAt - a.lastSeenAt,
  new: (a, b) => b.createdAt - a.createdAt,
  played: (a, b) => b.stats.played - a.stats.played,
  name: (a, b) => a.name.localeCompare(b.name, 'ar'),
};
const oneOf = <K extends string>(options: Record<K, unknown>, asked: unknown, otherwise: K): K =>
  typeof asked === 'string' && Object.hasOwn(options, asked) ? (asked as K) : otherwise;

/** All players in one list. It is read once and kept for a moment, because every page and filter needs all of it. */
export class Directory {
  private known: { at: number; players: Promise<AdminPlayer[]> } | null = null;

  constructor(private accounts: Accounts, private rooms: RoomManager) {}

  /** After a change, so the list shows it at once. */
  forget(): void {
    this.known = null;
  }

  async online(): Promise<Map<string, Pick<AdminPlayer, 'online' | 'playing' | 'room'>>> {
    const { answers } = await this.rooms.askServers<OnlineAnswer>({ what: 'online' });
    // A player's connection and table can be on two servers
    const tables = new Map(answers.flatMap((a) => a.playing).map((p) => [p.id, p]));
    return new Map(answers.flatMap((a) => a.here).map((id) => [id, { online: true, playing: tables.get(id)?.kind, room: tables.get(id)?.room }]));
  }

  private players(): Promise<AdminPlayer[]> {
    if (this.known && Date.now() - this.known.at < FRESH_MS) return this.known.players;
    const players = this.accounts.all(MOST).then((all) => all.map(playerView));
    players.catch(() => this.forget());
    this.known = { at: Date.now(), players };
    return players;
  }

  async page(asked: { show: unknown; sort: unknown; name: string; from: number }): Promise<AdminPlayers> {
    const [players, online] = await Promise.all([this.players(), this.online()]);
    const all = players.map((p) => ({ ...p, ...online.get(p.id) }));
    const counts = Object.fromEntries(
      Object.entries(SHOWN).map(([name, fits]) => [name, all.filter(fits).length])
    ) as AdminPlayers['counts'];
    const name = asked.name.toLowerCase();
    const found = all
      .filter(SHOWN[oneOf(SHOWN, asked.show, 'all')])
      .filter((p) => !name || p.name.toLowerCase().includes(name) || p.id === asked.name)
      .sort(ORDER[oneOf(ORDER, asked.sort, 'seen')]);
    const from = Math.max(0, Math.floor(asked.from));
    const next = from + PAGE < found.length ? from + PAGE : undefined;
    return { players: found.slice(from, from + PAGE), next, total: found.length, counts };
  }
}
