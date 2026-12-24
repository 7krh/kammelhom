import type { FinishedRound, MatchKind, ReplayRound, SavedReplay, Seat, Team } from '@kammelhom/engine';
import { kindOf } from '../rooms/staffActions.js';
import { SEATS } from '../rooms/seats.js';
import type { RoomContext } from '../rooms/types.js';
import { dayName } from '../store/stats.js';
import { finishedFilm, record, unpack } from './film.js';
import { roundsOf } from './replays.js';
import { inSeconds, type Db, type Item, type Page, type Write } from '../store/db.js';

/** Finished games stay this long. The privacy page says so too. */
const KEPT_MS = 90 * 86_400_000;
const DAY_MS = 86_400_000;
const PAGE = 30;
const RETRY_MS = [1000, 5000, 30_000];

/** Ids only: names are looked up when somebody reads it. */
interface Row {
  id: string;
  kind: MatchKind;
  private: boolean;
  people: { id: string; seat: Seat; left?: true }[];
  computers: number;
  score: [us: number, them: number];
  winner: Team | null;
  startedAt: number;
  endedAt: number;
}
export type RowItem = Item & Row;
export type GameItem = RowItem & { target: number; rounds: FinishedRound[]; table: string; matchId?: string };

const gameKey = (id: string) => ({ pk: `GAME#${id}`, sk: 'GAME' });
const replayKey = (id: string) => ({ pk: `GAME#${id}`, sk: 'REPLAY' });
/** `film` is missing for matches from before it was recorded. */
type ReplayItem = Item & { rounds: ReplayRound[]; film?: { people: string[]; deals: string[] } };
const playedBy = (userId: string) => `PLAYED_BY#${userId}`;
const dayOf = (day: string) => `GAMES#${day}`;

/** The same for one match on every server and after every retry. Starts with the time, so ids sort by it. */
export const recordId = ({ startedAt, shuffle }: RoomContext): string =>
  `${startedAt.toString(36).padStart(9, '0')}${shuffle.commitment.slice(0, 10)}`;

/** The key that reports about people at this table use. */
export const tableKey = (ctx: RoomContext): string =>
  ctx.contest?.kind === 'ranked' ? ctx.contest.matchId : `${ctx.state.roomId}@${ctx.createdAt}`;

/** Null for a game of one person against computers. */
function gameOf(ctx: RoomContext): GameItem | null {
  const { state, leftSeats, contest } = ctx;
  const seated = SEATS.filter((s) => !state.players[s].isBot).map((seat) => ({ id: state.players[seat].id, seat }));
  const gone = [...leftSeats]
    .filter(([id]) => !seated.some((p) => p.id === id))
    .map(([id, seat]) => ({ id, seat, left: true as const }));
  const people = [...seated, ...gone];
  if (people.length < 2) return null;
  const id = recordId(ctx);
  const endedAt = Date.now();
  const kind = kindOf(ctx);
  return {
    ...gameKey(id),
    gpk: dayOf(dayName(ctx.startedAt)),
    gsk: id,
    ttl: inSeconds(endedAt + KEPT_MS),
    id,
    // With only one of them left it looks like a game against computers
    kind: kind === 'bots' ? 'friends' : kind,
    private: ctx.isPrivate,
    people,
    computers: 4 - seated.length,
    score: [state.scoreUs, state.scoreThem],
    winner: state.phase === 'match_over' ? state.winnerTeam : null,
    startedAt: ctx.startedAt,
    endedAt,
    target: state.settings.targetScore,
    table: tableKey(ctx),
    ...(contest?.kind === 'ranked' && { matchId: contest.matchId }),
    rounds: state.history.map((r) => ({
      mode: r.mode,
      trump: r.trumpSuit,
      buyer: r.buyerSeat,
      double: r.doubleLevel,
      points: [r.pointsUs, r.pointsThem],
      total: [r.totalUsAfter, r.totalThemAfter],
      outcome: r.outcome,
    })),
  };
}

/** A game with its table, and one line per person to find it by. */
export class FinishedGames {
  private saved = new WeakMap<RoomContext, string>();

  constructor(private db: Db) {}

  /** Call it whenever something is sent to the table. Never throws: a match must go on without it. */
  film(ctx: RoomContext): void {
    // Nobody can look at a game against computers later
    if (kindOf(ctx) === 'bots' && ctx.leftSeats.size === 0) return;
    const id = recordId(ctx);
    if (this.saved.get(ctx) === id) return;
    try {
      record(ctx, id);
    } catch (err) {
      console.error('[games] step not recorded:', (err as Error).message);
    }
  }

  /** Never throws and never waits: a result must not depend on it. Doing it twice changes nothing. */
  record(ctx: RoomContext): void {
    const id = recordId(ctx);
    if (this.saved.get(ctx) === id) return;
    this.film(ctx);
    this.saved.set(ctx, id);
    const game = gameOf(ctx);
    if (!game) return;
    const film = finishedFilm(ctx.film);
    void this.save(game, { ...replayKey(id), ttl: game.ttl, rounds: structuredClone(roundsOf(ctx)), ...(film && { film }) });
  }

  private async save(game: GameItem, replay: ReplayItem, tries = 0): Promise<void> {
    const { gpk: _gpk, gsk: _gsk, target: _target, rounds: _rounds, table: _table, matchId: _matchId, ...row } = game;
    try {
      await this.db.write(
        { put: game, expect: 'new' },
        { put: replay },
        ...game.people.map(({ id }): Write => ({ put: { ...row, pk: playedBy(id), sk: game.id } as RowItem }))
      );
    } catch (err) {
      console.error('[games] not saved:', (err as Error).message);
      if (tries < RETRY_MS.length) setTimeout(() => void this.save(game, replay, tries + 1), RETRY_MS[tries]).unref();
    }
  }

  get(id: string): Promise<GameItem | null> {
    return this.db.get<GameItem>(gameKey(id));
  }

  /** `nameOf` looks up the name and picture of an account. */
  async replay(id: string, nameOf: (id: string) => Promise<SavedReplay['cast'][number]>): Promise<SavedReplay> {
    const saved = await this.db.get<ReplayItem>(replayKey(id));
    return {
      replay: saved?.rounds ?? null,
      film: saved?.film ? unpack(saved.film.deals) : null,
      cast: await Promise.all((saved?.film?.people ?? []).map(nameOf)),
    };
  }

  /** Newest first. A page may be short: `next` goes on. */
  async find(asked: { player?: string; with?: string; day?: string; kind?: MatchKind; after?: string }): Promise<Page<Row>> {
    const fits = (g: Row) =>
      (!asked.with || g.people.some((p) => p.id === asked.with)) &&
      (!asked.kind || g.kind === asked.kind) &&
      (!asked.day || dayName(g.startedAt) === asked.day);
    const items: Row[] = [];
    if (asked.player) {
      let next = asked.after;
      for (let i = 0; i < 10 && items.length < PAGE; i++) {
        const page: Page<RowItem> = await this.db.query<RowItem>(playedBy(asked.player), { reverse: true, limit: PAGE, after: next });
        items.push(...page.items.filter(fits));
        next = page.next;
        if (!next) break;
      }
      return { items, next };
    }
    // Day after day, back to the oldest that is kept
    const oldest = dayName(Date.now() - KEPT_MS);
    let [day, next] = (asked.after ?? '').split('|') as [string, string | undefined];
    day ||= asked.day ?? dayName();
    while (items.length < PAGE) {
      const page: Page<RowItem> = await this.db.queryIndex<RowItem>(dayOf(day), { reverse: true, limit: PAGE, after: next || undefined });
      items.push(...page.items.filter(fits));
      next = page.next;
      if (next) continue;
      day = dayName(Date.parse(day) - DAY_MS / 2);
      if (asked.day || day < oldest) return { items };
    }
    return { items, next: `${day}|${next ?? ''}` };
  }
}

/** Every game of somebody, for their download. Says nothing about the others. */
export async function gamesFor(db: Db, userId: string): Promise<Record<string, unknown>[]> {
  const found: Record<string, unknown>[] = [];
  let after: string | undefined;
  do {
    const page: Page<RowItem> = await db.query<RowItem>(playedBy(userId), { after });
    for (const { kind, score, winner, startedAt, endedAt, people } of page.items) {
      found.push({ sk: 'GAME', kind, score, winner, startedAt, endedAt, seat: people.find((p) => p.id === userId)?.seat });
    }
    after = page.next;
  } while (after);
  return found;
}

/** The games stay for the others, under an id without a name. */
export async function forgetGames(db: Db, userId: string): Promise<void> {
  for (;;) {
    const { items } = await db.query<RowItem>(playedBy(userId), { limit: 50 });
    if (items.length === 0) return;
    await db.write(...items.map(({ pk, sk }) => ({ remove: { pk, sk } })));
  }
}
