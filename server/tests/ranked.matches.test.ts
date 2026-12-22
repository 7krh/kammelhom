import { describe, expect, it } from 'vitest';
import { newMatchId, Matches, type MatchEnd, type MatchItem } from '../src/ranked/matches.js';
import type { Four } from '../src/ranked/matchmaker.js';
import { Seasons } from '../src/ranked/seasons.js';
import type { Item, Write } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';

const end = (over: Partial<MatchEnd> = {}): MatchEnd => ({ winner: 'us', left: [], score: [160, 90], seed: 's', ...over });
const ids = ['a', 'b', 'c', 'd'];

class FlakyDb extends MemoryDb {
  /** Fails the next result, before or after it was really saved. */
  failNext: 'before' | 'after' | null = null;
  override async write(...writes: Write[]): Promise<boolean> {
    const mode = writes.length > 10 ? this.failNext : null;
    if (mode) this.failNext = null;
    if (mode === 'before') throw new Error('unreachable');
    const done = await super.write(...writes);
    if (mode === 'after') throw new Error('answer lost');
    return done;
  }
}

function setup() {
  const db = new FlakyDb();
  const seasons = new Seasons(db, 3);
  const matches = new Matches(db, seasons);
  const start = async (players = ids) => {
    const four = players.map((userId, i) => ({ userId, mu: 1000, sigma: 250, partners: [], since: i * 7000 }));
    const matchId = newMatchId();
    const match = await matches.start(matchId, four as unknown as Four, 9, (await seasons.current())!);
    return { matchId, match };
  };
  const rating = (id: string, season = 0) => db.get<Item & { mu: number; games: number }>({ pk: `USER#${id}`, sk: `RATING#000${season}` });
  const outcomes = (m: MatchItem | null) => m!.players.map((p) => p.change!.outcome);
  return { db, seasons, matches, start, rating, outcomes };
}

describe('recording a ranked result', () => {
  it('changes ratings once, even when it arrives fifty times at once with different stories', async () => {
    const { db, matches, start, rating } = setup();
    const { matchId } = await start();
    const all = await Promise.all(
      Array.from({ length: 50 }, (_, i) => matches.finish(matchId, end({ winner: i % 2 ? 'us' : 'them' })))
    );
    expect(new Set(all.map((m) => JSON.stringify(m!.players))).size).toBe(1);
    for (const id of ids) {
      expect(await rating(id)).toMatchObject({ games: 1 });
      expect((await matches.history(id)).items).toHaveLength(1);
      expect(await matches.activeMatch(id)).toBeNull();
    }
    expect(await matches.unfinished()).toEqual([]);
    const pair = await db.get({ pk: 'PAIR#a#c', sk: '0' });
    expect(pair).toMatchObject({ partners: 1, opponents: 0, joinGaps: [14] });
    expect(await db.get({ pk: 'PAIR#a#b', sk: '0' })).toMatchObject({ partners: 0, opponents: 1, winsTogether: 0 });
  });

  it.each(['before', 'after'] as const)('can be repeated when the database fails %s saving', async (mode) => {
    const { db, matches, start, rating, outcomes } = setup();
    const { matchId } = await start();
    db.failNext = mode;
    await expect(matches.finish(matchId, end())).rejects.toThrow();
    const again = await matches.finish(matchId, end());
    expect(outcomes(again)).toEqual(['win', 'loss', 'win', 'loss']);
    expect(await rating('a')).toMatchObject({ games: 1 });
  });

  it('lets nobody into a second match, and makes the same match only once', async () => {
    const { matches, start } = setup();
    const { matchId, match } = await start();
    expect(match).toMatchObject({ status: 'active' });
    expect((await start(['d', 'e', 'f', 'g'])).match).toBeNull();
    expect(await matches.activeMatch('e')).toBeNull();
    const four = ids.map((userId) => ({ userId })) as unknown as Four;
    expect(await matches.start(matchId, four, 1, { id: 0 } as never)).toMatchObject({ matchId, searching: 9 });
  });

  it('makes a leaver lose, protects the partner from a loss, and gives them a win', async () => {
    const { matches, start, outcomes, rating } = setup();
    const lost = await matches.finish((await start()).matchId, end({ winner: 'them', left: [0] }));
    expect(outcomes(lost)).toEqual(['left', 'win', 'void', 'win']);
    expect((await rating('a'))!.mu).toBeLessThan(1000);
    expect(await rating('c')).toBeNull();
    const won = await matches.finish((await start(['e', 'f', 'g', 'h'])).matchId, end({ winner: 'us', left: [0] }));
    expect(outcomes(won)).toEqual(['left', 'loss', 'win', 'loss']);
    expect((await rating('e'))!.mu).toBeLessThan(1000);
  });

  it('changes nothing in a void match, except for who left', async () => {
    const { matches, start, outcomes, rating } = setup();
    const match = await matches.finish((await start()).matchId, end({ winner: null, left: [3] }));
    expect(match!.status).toBe('void');
    expect(outcomes(match)).toEqual(['void', 'void', 'void', 'left']);
    expect([await rating('a'), await rating('b'), await rating('c')]).toEqual([null, null, null]);
    expect(await rating('d')).toMatchObject({ games: 1, wins: 0 });
    expect(await matches.activeMatch('a')).toBeNull();
  });

  it('makes cooldowns longer each time', async () => {
    const { matches, start } = setup();
    const minutes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const match = await matches.finish((await start()).matchId, end({ left: [0] }));
      minutes.push(((await matches.standing('a')).cooldownUntil - match!.endedAt!) / 60_000);
    }
    expect(minutes).toEqual([5, 30, 120, 1440, 1440]);
    const day = Date.parse('2026-12-22T12:00:00Z');
    const declines = [];
    for (let i = 0; i < 4; i++) declines.push(((await matches.declined('z', day)) - day) / 60_000);
    expect(declines).toEqual([1, 5, 15, 15]);
    expect((await matches.declined('z', day + 86_400_000)) - day - 86_400_000).toBe(60_000);
  });

  it('remembers the last three partners', async () => {
    const { matches, start } = setup();
    for (const p of ['p1', 'p2', 'p3', 'p4']) {
      await matches.finish((await start(['a', 'b', p, 'd'])).matchId, end());
    }
    expect((await matches.standing('a')).partners).toEqual(['p4', 'p3', 'p2']);
  });

  it('counts a match for the season it started in, and starts the next season from a soft reset', async () => {
    const { matches, seasons, start } = setup();
    const { matchId } = await start();
    const now = Date.now();
    await seasons.change(0, { endsAt: now + 1 }, now);
    const next = (await seasons.current(now + 2))!;
    expect(next.id).toBe(1);
    await matches.finish(matchId, end());
    const old = (await matches.rating('a', 0)).rating;
    expect(old.games).toBe(1);
    const { rating, item } = await matches.rating('a', 1);
    expect(item).toBeNull();
    expect(rating).toMatchObject({ games: 0, placementsLeft: 9, mu: 1000 + 0.75 * (old.mu - 1000) });
    expect((await matches.rating('new', 1)).rating.placementsLeft).toBe(10);
  });
});

describe('leaderboard', () => {
  it('orders low, high, negative and equal points, and lists nobody before the placements end', async () => {
    const { db, matches } = setup();
    const put = (userId: string, points: number, games: number) =>
      db.write({
        put: {
          pk: `USER#${userId}`, sk: 'RATING#0000', userId, seasonId: 0, mu: points + 50, sigma: 300, games, wins: 0,
          placementsLeft: Math.max(0, 10 - games), rank: games < 10 ? null : 'gold',
        } as Item,
      });
    // One more match each writes the item the real way
    const players: [string, number, number][] = [['neg', -400, 20], ['low', 950, 20], ['high', 1450, 20], ['fresh', 2000, 3]];
    for (const p of players) await put(...p);
    const four = players.map(([userId]) => ({ userId, mu: 0, sigma: 100, partners: [], since: 0 })) as unknown as Four;
    const matchId = newMatchId();
    await matches.start(matchId, four, 4, (await matches.seasons.current())!);
    await matches.finish(matchId, end());
    const board = await matches.board(0);
    expect(board.map((r) => r.userId)).toEqual(['high', 'low', 'neg']);
    expect(board[2].points).toBeLessThan(0);
  });
});
