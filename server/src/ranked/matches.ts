import { randomBytes } from 'node:crypto';
import {
  DUELS_MANY,
  DUELS_ONE_SIDED,
  partnerOf,
  rankAt,
  teamOf,
  type PlayedMatch,
  type PointPart,
  type PlayerReportReason,
  type RankedResult,
  type RankId,
  type Season,
  type Seat,
  type Team,
} from '@kammelhom/engine';
import { userPk } from '../store/accounts.js';
import { sha256 } from '../auth/crypto.js';
import { inSeconds, update, type Db, type Item, type Key, type Page, type Write } from '../store/db.js';
import { COMPUTER_IDS, computerOf, computerRating, isComputer } from './computers.js';
import type { Four } from './matchmaker.js';
import {
  afterMatch,
  movedTo,
  newRating,
  placementsLeft,
  pointsAt,
  pointsFor,
  qualityOf,
  softReset,
  type MatchNews,
  type Rating,
  type Tally,
} from './points.js';
import { rate, RATING_VERSION, winChance } from './rating.js';
import { aboutPk, type AboutItem, type ReportItem } from './reported.js';
import type { Seasons } from './seasons.js';
import { newStanding, standingKey, type Standing } from './standing.js';

export type Outcome = PlayedMatch['outcome'];

export interface RatingItem extends Item, Rating {
  userId: string;
  seasonId: number;
  /** Missing on items from before the points had their own rules. */
  ratingVersion?: number;
}

/** A line of the leaderboard. */
export type BoardLine = Pick<RatingItem, 'userId' | 'points' | 'games' | 'wins'>;

/** What one player had before the match and has after it. */
interface Change {
  outcome: Outcome;
  pointsBefore: number;
  pointsAfter: number;
  /** Null while the first matches of a season decide it. */
  rankBefore: RankId | null;
  rankAfter: RankId | null;
  placementsLeft: number;
  parts: PointPart[];
  quality?: number;
}

export interface MatchItem extends Item {
  matchId: string;
  seasonId: number;
  status: 'active' | 'finished' | 'void';
  startedAt: number;
  endedAt?: number;
  /** How many players were in the queue, to tell chance from arrangement when a pair keeps meeting. */
  searching: number;
  ratingVersion: number;
  /** By seat. */
  players: { userId: string; joinedAt: number; mu: number; sigma: number; change?: Change }[];
  score?: [us: number, them: number];
  /** Staff took it back. `players` still say what it had changed. */
  undoneAt?: number;
  /** Rebuilds every deal of the match. */
  seed?: string;
}

interface PlayedItem extends Item, PlayedMatch {}

interface PairItem extends Item {
  partners: number;
  opponents: number;
  winsTogether: number;
  /** Seconds between their queue joins, for the last matches. */
  joinGaps: number[];
  /** Matches against each other, and how many the first of the two ids won. */
  duels?: { games: number; firstWon: number };
}
/** Pairs whose matches against each other look arranged, by season. */
const oddPairs = (seasonId: number) => `ODD_PAIRS#${seasonId}`;
const isOdd = ({ games, firstWon }: { games: number; firstWon: number }) =>
  games >= DUELS_MANY && Math.max(firstWon, games - firstWon) / games >= DUELS_ONE_SIDED;

/** What follows a player from match to match. */
/** How a match ended. Without a winner it is void, and only those who left lose. */
export interface MatchEnd {
  winner: Team | null;
  /** Seats whose player left for good. */
  left: Seat[];
  score: [us: number, them: number];
  seed: string;
  /** How the people played. */
  tallies?: Partial<Record<Seat, Tally>>;
}

export const REPORTS = 'REPORTS';
export const CLOSED = 'REPORTS#CLOSED';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const REPORT_KEPT_MS = 365 * DAY;
const BOARD_SIZE = 1000;
const BOARD_FRESH_MS = 15_000;
const ACTIVE = 'MATCHES#ACTIVE';

const SEATS: Seat[] = [0, 1, 2, 3];
const matchKey = (matchId: string): Key => ({ pk: `MATCH#${matchId}`, sk: 'MATCH' });
const activeKey = (userId: string): Key => ({ pk: userPk(userId), sk: 'ACTIVE' });
const ratingKey = (userId: string, seasonId: number): Key => ({
  pk: userPk(userId),
  sk: `RATING#${String(seasonId).padStart(4, '0')}`,
});
const boardOf = (seasonId: number) => `LADDER#${seasonId}`;
/** Sort keys are text: same length and never negative, so 950 comes before 1000. */
const sortable = (n: number) => String(n + 1_000_000).padStart(8, '0');
const expecting = (item: Item | null): 'new' | number => item?.v ?? 'new';

/** Ordered by time, so a player's history reads newest first. */
export const newMatchId = (now = Date.now()): string =>
  (now.toString(36).padStart(9, '0') + randomBytes(5).toString('hex')).toUpperCase();

/** Everything about ranked play that must last: ratings, matches, history and pairs. */
export class Matches {
  private boards = new Map<number, { readAt: number; rows: Promise<BoardLine[]> }>();

  constructor(
    private db: Db,
    readonly seasons: Seasons
  ) {}

  // --- Players ---

  async standing(userId: string): Promise<Standing> {
    return (await this.db.get<Standing>(standingKey(userId))) ?? newStanding(userId);
  }

  async activeMatch(userId: string): Promise<string | null> {
    return (await this.db.get<Item & { matchId: string }>(activeKey(userId)))?.matchId ?? null;
  }

  /** Someone who has not played this season starts from their last one. */
  async rating(userId: string, seasonId: number): Promise<{ rating: Rating; item: RatingItem | null }> {
    const item = await this.db.get<RatingItem>(ratingKey(userId, seasonId));
    if (item) return { rating: current(item), item };
    if (isComputer(userId)) return { rating: computerRating(userId), item: null };
    const [{ items }, seasons] = await Promise.all([
      this.db.query<RatingItem>(userPk(userId), { prefix: 'RATING#' }),
      this.seasons.list(),
    ]);
    const order = seasons.map((s) => s.id);
    const last = items
      .filter((r) => order.indexOf(r.seasonId) < order.indexOf(seasonId))
      .sort((a, b) => order.indexOf(b.seasonId) - order.indexOf(a.seasonId))[0];
    return { rating: last ? softReset(current(last)) : newRating(), item: null };
  }

  // --- Matches ---

  get(matchId: string): Promise<MatchItem | null> {
    return this.db.get<MatchItem>(matchKey(matchId));
  }

  /** Safe to call again. Null when one of the four is still in another match. */
  async start(matchId: string, four: Four, searching: number, season: Season): Promise<MatchItem | null> {
    const now = Date.now();
    const match: MatchItem = {
      ...matchKey(matchId),
      gpk: ACTIVE,
      gsk: sortable(now),
      matchId,
      seasonId: season.id,
      status: 'active',
      startedAt: now,
      searching,
      ratingVersion: RATING_VERSION,
      players: four.map(({ userId, since, mu, sigma }) => ({ userId, joinedAt: since, mu, sigma })),
    };
    const isNew = await this.db.write(
      { put: match, expect: 'new' },
      ...four.filter((p) => !isComputer(p.userId)).map((p) => ({ put: { ...activeKey(p.userId), matchId } as Item, expect: 'new' as const }))
    );
    return isNew ? match : this.get(matchId);
  }

  /** Someone who left for good may play elsewhere. Their loss is saved when the match ends. */
  async release(userId: string, matchId: string): Promise<void> {
    const active = await this.db.get<Item & { matchId: string }>(activeKey(userId));
    if (active?.matchId === matchId) await this.db.write({ remove: activeKey(userId), expect: active.v! });
  }

  /** Matches nobody has finished yet, and when their server last showed a sign of life. */
  async unfinished(): Promise<{ matchId: string; aliveAt: number }[]> {
    const found: { matchId: string; aliveAt: number }[] = [];
    let after: string | undefined;
    do {
      const page: Page<MatchItem> = await this.db.queryIndex<MatchItem>(ACTIVE, { after });
      found.push(...page.items.map((m) => ({ matchId: m.matchId, aliveAt: Number(m.gsk) - 1_000_000 })));
      after = page.next;
    } while (after);
    return found;
  }

  async keepAlive(matchId: string): Promise<void> {
    await update<MatchItem>(this.db, matchKey(matchId), (m) =>
      m?.status === 'active' ? { ...m, gsk: sortable(Date.now()) } : null
    );
  }

  /** Records a result once. Every later call, with any outcome, returns that first result. */
  async finish(matchId: string, end: MatchEnd): Promise<MatchItem | null> {
    for (let i = 0; i < 10; i++) {
      const match = await this.get(matchId);
      if (match?.status !== 'active') return match;
      const { finished, writes } = await this.result(match, end);
      if (await this.db.write({ put: finished, expect: match.v }, ...writes)) {
        this.boards.delete(match.seasonId);
        return finished;
      }
      await new Promise((ok) => setTimeout(ok, Math.random() * 30 * (i + 1)));
    }
    throw new Error(`too many writers for match ${matchId}`);
  }

  private async result(match: MatchItem, end: MatchEnd): Promise<{ finished: MatchItem; writes: Write[] }> {
    const now = Date.now();
    const { matchId, seasonId } = match;
    const ids = match.players.map((p) => p.userId);
    const [ratings, standings, actives] = await Promise.all([
      Promise.all(ids.map((id) => this.rating(id, seasonId))),
      Promise.all(ids.map((id) => (isComputer(id) ? null : this.db.get<Standing>(standingKey(id))))),
      Promise.all(ids.map((id) => (isComputer(id) ? null : this.db.get<Item & { matchId: string }>(activeKey(id))))),
    ]);
    const writes: Write[] = [];

    const players = SEATS.map((seat) => {
      const userId = ids[seat];
      const partner = partnerOf(seat);
      const { item } = ratings[seat];
      const rating = { ...ratings[seat].rating, points: pointsAt(ratings[seat].rating, now) };
      const isUnranked = placementsLeft(rating) > 0;
      if (isUnranked && !isComputer(userId)) rating.points = 0;
      const outcome = outcomeFor(seat, end);
      const tally = end.tallies?.[seat];
      const quality = qualityOf(tally) ?? undefined;
      let after: Rating = rating;
      let parts: PointPart[] = [];
      if (outcome !== 'void') {
        const news = {
          won: outcome === 'win',
          left: outcome === 'left',
          margin: end.winner ? Math.abs(end.score[0] - end.score[1]) : null,
          tally,
        };
        ({ after, parts } = rated(ratings.map((r) => r.rating), seat, news, isComputer(userId), now));
        writes.push({ put: ratingItem(userId, seasonId, after), expect: expecting(item) });
      }
      const change: Change = {
        outcome,
        ...{ pointsBefore: rating.points, pointsAfter: after.points },
        rankBefore: isUnranked ? null : rankAt(rating.points),
        rankAfter: placementsLeft(after) > 0 ? null : rankAt(after.points),
        placementsLeft: placementsLeft(after),
        parts,
        quality,
      };
      const row = { ...match.players[seat], mu: rating.mu, sigma: rating.sigma, change };
      if (isComputer(userId)) return row;
      const played: PlayedMatch = {
        id: matchId,
        endedAt: now,
        outcome,
        pointsBefore: change.pointsBefore,
        pointsAfter: change.pointsAfter,
        seasonId,
        quality,
        placement: isUnranked || undefined,
      };
      writes.push({ put: { pk: userPk(userId), sk: `PLAYED#${matchId}`, ...played } as PlayedItem });
      // Someone who left can be in their next match already
      const active = actives[seat];
      if (active?.matchId === matchId) writes.push({ remove: activeKey(userId), expect: active.v! });
      const standing = standings[seat];
      let next = standing ?? newStanding(userId);
      if (end.winner) next = { ...next, partners: [ids[partner], ...next.partners].slice(0, 3) };
      if (outcome === 'left') {
        const leaves = next.leaves.filter((at) => at > now - 7 * DAY);
        next = { ...next, leaves: [...leaves, now] };
      }
      writes.push({ put: next, expect: expecting(standing) });
      return row;
    });

    if (end.winner) writes.push(...(await this.pairs(match, end.winner)));
    const { gpk: _gpk, gsk: _gsk, ...rest } = match;
    const finished: MatchItem = {
      ...rest,
      status: end.winner ? 'finished' : 'void',
      endedAt: now,
      players,
      score: end.score,
      seed: end.seed,
    };
    return { finished, writes };
  }

  /** A match between computer players: only their points change. */
  async recordComputers(ids: string[], seasonId: number, end: { winner: Team; score: [number, number] }): Promise<void> {
    for (let i = 0; i < 10; i++) {
      const now = Date.now();
      const ratings = await Promise.all(ids.map((id) => this.rating(id, seasonId)));
      const margin = Math.abs(end.score[0] - end.score[1]);
      const writes = SEATS.map((seat): Write => {
        const news = { won: teamOf(seat) === end.winner, left: false, margin };
        const { after } = rated(ratings.map((r) => r.rating), seat, news, true, now);
        return { put: ratingItem(ids[seat], seasonId, after), expect: expecting(ratings[seat].item) };
      });
      if (await this.db.write(...writes)) return void this.boards.delete(seasonId);
    }
  }

  /** Who met whom, from the first day on, so a reviewer can look back. */
  private pairs(match: MatchItem, winner: Team): Promise<Write[]> {
    const pairs = SEATS.flatMap((a) => SEATS.filter((b) => b > a).map((b): [Seat, Seat] => [a, b]));
    return Promise.all(
      pairs.filter((pair) => !pair.some((s) => isComputer(match.players[s].userId))).map(async ([a, b]) => {
        const [low, high] = [match.players[a].userId, match.players[b].userId].sort();
        const key: Key = { pk: `PAIR#${low}#${high}`, sk: String(match.seasonId) };
        const before = await this.db.get<PairItem>(key);
        const together = teamOf(a) === teamOf(b);
        const gap = inSeconds(Math.abs(match.players[a].joinedAt - match.players[b].joinedAt));
        const duels = { ...(before?.duels ?? { games: 0, firstWon: 0 }) };
        if (!together) {
          const firstSeat = match.players[a].userId === low ? a : b;
          duels.games++;
          if (teamOf(firstSeat) === winner) duels.firstWon++;
        }
        const item: PairItem = {
          ...key,
          ...(isOdd(duels) && { gpk: oddPairs(match.seasonId), gsk: `${low}#${high}` }),
          duels,
          partners: (before?.partners ?? 0) + (together ? 1 : 0),
          opponents: (before?.opponents ?? 0) + (together ? 0 : 1),
          winsTogether: (before?.winsTogether ?? 0) + (together && teamOf(a) === winner ? 1 : 0),
          joinGaps: [...(before?.joinGaps ?? []), gap].slice(-20),
        };
        return { put: item, expect: expecting(before) };
      })
    );
  }

  /** Only the running season. */
  async oddPairs(): Promise<{ id: string; winner: string; loser: string; games: number; wins: number }[]> {
    const season = await this.seasons.current();
    if (!season) return [];
    const { items } = await this.db.queryIndex<PairItem>(oddPairs(season.id), { limit: 30 });
    return items.map(({ gsk, duels }) => {
      const [first, second] = gsk!.split('#');
      const { games, firstWon } = duels!;
      const isFirst = firstWon * 2 > games;
      return { id: gsk!, winner: isFirst ? first : second, loser: isFirst ? second : first, games, wins: isFirst ? firstWon : games - firstWon };
    });
  }

  /** Somebody looked at them and it was fine: counts from zero again. */
  async clearPair(id: string): Promise<boolean> {
    const season = await this.seasons.current();
    const key: Key = { pk: `PAIR#${id}`, sk: String(season?.id) };
    const cleared = await update<PairItem>(this.db, key, (p) => p && { ...p, gpk: undefined, gsk: undefined, duels: { games: 0, firstWon: 0 } });
    return cleared !== null;
  }

  // --- Changes by staff ---

  /** Sets the points of this season. Null without a rank. */
  async movePoints(userId: string, points: number): Promise<{ write: Write; points: [before: number, after: number] } | null> {
    const now = Date.now();
    const season = await this.seasons.current(now);
    const { rating, item } = season ? await this.rating(userId, season.id) : { rating: null, item: null };
    if (!season || !item || !rating || placementsLeft(rating) > 0) return null;
    this.boards.delete(season.id);
    return {
      write: { put: ratingItem(userId, season.id, movedTo(rating, points, now)), expect: item.v! },
      points: [pointsAt(rating, now), points],
    };
  }

  /** Starts this season again, as if they had never played ranked. */
  async resetRank(userId: string): Promise<Write | null> {
    const season = await this.seasons.current();
    const item = season && (await this.rating(userId, season.id)).item;
    if (!season || !item) return null;
    this.boards.delete(season.id);
    return { put: ratingItem(userId, season.id, { ...newRating(), resetAt: Date.now() }), expect: item.v! };
  }

  async canUndo(match: MatchItem): Promise<boolean> {
    if (match.status === 'active' || match.undoneAt || !match.players.some((p) => p.change && p.change.outcome !== 'void')) return false;
    return (await this.seasons.current())?.id === match.seasonId;
  }

  /**
   * Takes a match back for all four: the points and what it said about their skill. Matches played since then stay.
   * False when there is nothing to take back.
   */
  async undo(matchId: string, more: () => Write[]): Promise<boolean> {
    for (let i = 0; i < 10; i++) {
      const now = Date.now();
      const match = await this.get(matchId);
      if (!match || !(await this.canUndo(match))) return false;
      const writes = await Promise.all(match.players.map(async (p, seat): Promise<Write[]> => {
        const { userId, change } = p;
        if (!change || change.outcome === 'void') return [];
        const { rating, item } = await this.rating(userId, match.seasonId);
        const played = isComputer(userId)
          ? null
          : await this.db.get<PlayedItem>({ pk: userPk(userId), sk: `PLAYED#${matchId}` });
        const writes: Write[] = [];
        if (played) writes.push({ put: { ...played, outcome: 'void', pointsAfter: played.pointsBefore } as PlayedItem, expect: played.v! });
        // Deleted or reset since then: nothing of this match is left
        if (!item || rating.games === 0 || (rating.resetAt ?? 0) > (match.endedAt ?? 0)) return writes;
        const partner = match.players[partnerOf(seat as Seat)];
        const [x, y] = match.players.filter((o) => o !== p && o !== partner);
        const won = change.outcome === 'win';
        const learned = isComputer(userId) ? 0 : rate(p, partner, [x, y], won).mu - p.mu;
        // The first matches of a season move no points one by one
        const moved = change.rankBefore === null && !isComputer(userId) ? 0 : change.pointsAfter - change.pointsBefore;
        const back: Rating = {
          ...rating,
          mu: rating.mu - learned,
          points: Math.max(0, pointsAt(rating, now) - moved),
          games: rating.games - 1,
          wins: Math.max(0, rating.wins - (won ? 1 : 0)),
          streak: 0,
        };
        if (placementsLeft(back) > 0 && !isComputer(userId)) back.points = 0;
        return [...writes, { put: ratingItem(userId, match.seasonId, back), expect: item.v! }];
      }));
      if (await this.db.write({ put: { ...match, undoneAt: now } as MatchItem, expect: match.v! }, ...writes.flat(), ...more())) {
        this.boards.delete(match.seasonId);
        return true;
      }
    }
    throw new Error(`too many writers for match ${matchId}`);
  }

  // --- Reading ---

  async history(userId: string, after?: string): Promise<Page<PlayedMatch>> {
    const page = await this.db.query<PlayedItem>(userPk(userId), { prefix: 'PLAYED#', reverse: true, limit: 20, after });
    const matches = page.items.map(({ id, endedAt, outcome, pointsBefore, pointsAfter, seasonId, quality, placement }) => ({
      id, endedAt, outcome, pointsBefore, pointsAfter, seasonId, quality, placement,
    }));
    return { items: matches, next: page.next };
  }

  /** The best players of a season, best first. Kept for a moment, because everyone asks for the same list. */
  board({ id: seasonId, endsAt }: Pick<Season, 'id' | 'endsAt'>): Promise<BoardLine[]> {
    const known = this.boards.get(seasonId);
    if (known && Date.now() - known.readAt < BOARD_FRESH_MS) return known.rows;
    const rows = this.readBoard(seasonId, Math.min(Date.now(), endsAt));
    this.boards.set(seasonId, { readAt: Date.now(), rows });
    rows.catch(() => this.boards.delete(seasonId));
    return rows;
  }

  private async readBoard(seasonId: number, now: number): Promise<BoardLine[]> {
    const rows: RatingItem[] = [];
    let after: string | undefined;
    do {
      const page: Page<RatingItem> = await this.db.queryIndex<RatingItem>(boardOf(seasonId), { reverse: true, after });
      rows.push(...page.items);
      after = page.next;
    } while (after && rows.length < BOARD_SIZE);
    // A computer player who has not played yet this season stands where it starts
    const listed = rows.filter((r) => (isComputer(r.userId) ? computerOf(r.userId) : placementsLeft(r) === 0));
    const known = new Set(rows.map((r) => r.userId));
    const resting = COMPUTER_IDS.filter((id) => !known.has(id)).map((userId) => ({ userId, ...computerRating(userId) }));
    return [...listed, ...resting]
      .map((r) => ({ userId: r.userId, points: pointsAt(r, now), games: r.games, wins: r.wins }))
      // With equal points, people stand above computer players
      .sort((a, b) => b.points - a.points || Number(isComputer(a.userId)) - Number(isComputer(b.userId)))
      .slice(0, BOARD_SIZE);
  }

  /** The open ones, oldest first, or the decided ones, newest first. */
  reports(after?: string, closed = false): Promise<Page<ReportItem>> {
    return this.db.queryIndex<ReportItem>(closed ? CLOSED : REPORTS, { reverse: closed, limit: 30, after });
  }

  reportOf(key: Key): Promise<ReportItem | null> {
    return this.db.get<ReportItem>(key);
  }

  /** All reports from one table. */
  async reportsAt(table: string): Promise<ReportItem[]> {
    return (await this.db.query<ReportItem>(`REPORT#${table}`)).items;
  }

  /** The last reports about a player, newest first. */
  async reportsAbout(userId: string): Promise<ReportItem[]> {
    const { items } = await this.db.query<AboutItem>(aboutPk(userId), { reverse: true, limit: 10 });
    return (await Promise.all(items.map((i) => this.reportOf(i.report)))).filter((r) => r !== null);
  }

  /** Keeps a player out of ranked, or lets them back with 0. */
  async rankedBan(userId: string, bannedUntil: number): Promise<Write> {
    const standing = await this.db.get<Standing>(standingKey(userId));
    return { put: { ...(standing ?? newStanding(userId)), bannedUntil } as Standing, expect: expecting(standing) };
  }

  /** For a person to read. One per reporter and player in a match; a report never punishes by itself. */
  async report(table: string, by: string, about: string, reason: PlayerReportReason, said: string[] = [], game?: string): Promise<void> {
    const now = Date.now();
    const at = new Date(now).toISOString();
    const key = { pk: `REPORT#${table}`, sk: `${by}#${about}` };
    const ttl = inSeconds(now + REPORT_KEPT_MS);
    await this.db.write(
      { put: { ...key, gpk: REPORTS, gsk: at, ttl, ...{ table, by, about, reason, said, game } }, expect: 'new' },
      { put: { pk: aboutPk(about), sk: `${at}#${sha256(key.pk + key.sk)}`, ttl, report: key } as AboutItem }
    );
  }
}

/** What a match does to one of the four. The computer players' own skill never changes. */
function rated(four: Rating[], seat: Seat, news: Omit<MatchNews, 'expected'>, steady: boolean, now: number) {
  const me = four[seat];
  const mate = four[partnerOf(seat)];
  const [x, y] = SEATS.filter((s) => teamOf(s) !== teamOf(seat)).map((s) => four[s]);
  const skill = steady ? { mu: me.mu, sigma: me.sigma } : rate(me, mate, [x, y], news.won);
  const before = { ...me, points: pointsAt(me, now) };
  return afterMatch(before, skill, { ...news, steady, expected: winChance([me, mate], [x, y]) }, now);
}

/** Protects the partner of someone who left: their win counts, their loss does not. */
function outcomeFor(seat: Seat, end: MatchEnd): Outcome {
  if (end.left.includes(seat)) return 'left';
  if (!end.winner) return 'void';
  if (teamOf(seat) === end.winner) return 'win';
  return end.left.includes(partnerOf(seat)) ? 'void' : 'loss';
}

function ratingItem(userId: string, seasonId: number, rating: Rating): RatingItem {
  const { mu, sigma, points, games, wins, streak, shield, lastAt, tally, best, resetAt } = rating;
  return {
    ...ratingKey(userId, seasonId),
    ...((isComputer(userId) || placementsLeft(rating) === 0) && { gpk: boardOf(seasonId), gsk: sortable(points) }),
    ratingVersion: RATING_VERSION,
    ...{ userId, seasonId, mu, sigma, points, games, wins, streak, shield, lastAt, tally, best, resetAt },
  };
}

/** Ratings from before the points had their own rules keep the skill, and start on the way to its points. */
const current = (item: RatingItem): Rating =>
  item.ratingVersion === RATING_VERSION
    ? item
    : {
        ...newRating(),
        ...{ mu: item.mu, sigma: item.sigma, games: item.games, wins: item.wins },
        points: Math.round(0.6 * pointsFor(item.mu)),
      };

export function resultFor(match: MatchItem, userId: string): RankedResult | null {
  const change = match.players.find((p) => p.userId === userId)?.change;
  if (!change) return null;
  return { matchId: match.matchId, ...change, partnerLeft: change.outcome === 'void' && match.status === 'finished' };
}
