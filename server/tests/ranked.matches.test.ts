import { CHARACTERS } from '@kammelhom/engine';
import { describe, expect, it } from 'vitest';
import { newMatchId, Matches, type MatchEnd, type MatchItem } from '../src/ranked/matches.js';
import { ComputerMatches } from '../src/ranked/computerMatches.js';
import { computerRating } from '../src/ranked/computers.js';
import type { Four } from '../src/ranked/matchmaker.js';
import { newRating } from '../src/ranked/points.js';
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
    expect(rating).toMatchObject({ games: 0, points: 0, mu: 1000 + 0.75 * (old.mu - 1000) });
    expect((await matches.rating('new', 1)).rating.points).toBe(0);
  });
});

describe('changes by staff', () => {
  const played = async (matches: Matches, start: () => Promise<{ matchId: string }>, times: number) => {
    let last = '';
    for (let i = 0; i < times; i++) await matches.finish((last = (await start()).matchId), end());
    return last;
  };
  const about = async (matches: Matches, id: string) => {
    const { points, mu, games, wins } = (await matches.rating(id, 0)).rating;
    return { points, mu: Math.round(mu * 1000), games, wins };
  };

  it('take a match back for all four, once, also with matches after it', async () => {
    const { matches, start } = setup();
    await played(matches, start, 6);
    const before = await Promise.all(ids.map((id) => about(matches, id)));
    const matchId = await played(matches, start, 1);
    expect(await Promise.all(ids.map((id) => about(matches, id)))).not.toEqual(before);
    expect(await matches.undo(matchId, () => [])).toBe(true);
    expect(await Promise.all(ids.map((id) => about(matches, id)))).toEqual(before);
    expect((await matches.history('a')).items.find((m) => m.id === matchId)).toMatchObject({ outcome: 'void', pointsAfter: before[0].points });
    expect(await matches.undo(matchId, () => [])).toBe(false);

    const second = await played(matches, start, 1);
    const change = (await matches.get(second))!.players[0].change!;
    await played(matches, start, 1);
    const now = await about(matches, 'a');
    await matches.undo(second, () => []);
    expect((await about(matches, 'a')).points).toBe(now.points - (change.pointsAfter - change.pointsBefore));
  });

  it('take back one of the first matches without touching points, and leave a fresh start alone', async () => {
    const { matches, start } = setup();
    const first = await played(matches, start, 1);
    const last = await played(matches, start, 6);
    const { points, games } = await about(matches, 'a');
    await matches.undo(first, () => []);
    expect(await about(matches, 'a')).toMatchObject({ points, games: games - 1 });

    const { put } = (await matches.resetRank('a')) as { put: Item };
    expect(put).toMatchObject({ games: 0, points: 0 });
    expect(put.gpk).toBeUndefined();
    await setPut(matches, put);
    await matches.undo(last, () => []);
    expect(await about(matches, 'a')).toMatchObject({ points: 0, games: 0 });
  });

  it('move the points and the skill together, and need a rank', async () => {
    const { db, matches, start } = setup();
    expect(await matches.movePoints('a', 500)).toBeNull();
    await played(matches, start, 1);
    expect(await matches.movePoints('a', 500)).toBeNull();
    await played(matches, start, 5);
    const before = await about(matches, 'a');
    const moved = (await matches.movePoints('a', before.points + 100))!;
    expect(moved.points).toEqual([before.points, before.points + 100]);
    await db.write(moved.write);
    const after = await about(matches, 'a');
    expect(after.points).toBe(before.points + 100);
    expect(after.mu).toBeGreaterThan(before.mu);
  });
  const setPut = (matches: Matches, put: Item) => (matches as unknown as { db: MemoryDb }).db.write({ put });
});

describe('computer players', () => {
  const [weak, strong] = ['bot:' + CHARACTERS[0].id, 'bot:' + CHARACTERS.at(-1)!.id];

  it('win and lose points like everyone, but keep their skill and leave no traces of people', async () => {
    const { db, matches, start, rating } = setup();
    const end1 = await matches.finish((await start(['a', weak, strong, 'b'])).matchId, end());
    expect(end1!.players.map((p) => p.change!.outcome)).toEqual(['win', 'loss', 'win', 'loss']);
    const before = computerRating(strong);
    expect(await rating(strong)).toMatchObject({ games: 1, wins: 1, mu: before.mu });
    expect((await matches.rating(strong, 0)).rating.points).toBeGreaterThan(before.points);
    expect((await matches.history(strong)).items).toEqual([]);
    expect(await db.get({ pk: `USER#${strong}`, sk: 'RANKED' })).toBeNull();
    expect(await db.get({ pk: 'PAIR#a#b', sk: '0' })).toMatchObject({ opponents: 1 });
    expect((await matches.standing('a')).partners).toEqual([strong]);
  });

  it('meet each other in real matches, one at a time for all servers', { timeout: 30_000 }, async () => {
    const { db, matches, seasons } = setup();
    const servers = [1, 2].map(() => new ComputerMatches(db, matches, () => seasons.current()));
    const now = Date.now();
    expect((await Promise.all(servers.map((s) => s.playNext(now)))).filter(Boolean)).toHaveLength(1);
    expect(await servers[0].playNext(now + 1)).toBe(false);
    const played = (await matches.board((await seasons.current())!)).filter((r) => r.games > 0);
    expect(played).toHaveLength(4);
    expect(played.reduce((wins, r) => wins + r.wins, 0)).toBe(2);
    expect(await matches.unfinished()).toEqual([]);
  });

  it('can be in two matches at once', async () => {
    const { matches, start, rating } = setup();
    const [one, two] = [await start(['a', weak, strong, 'b']), await start(['c', weak, strong, 'd'])];
    expect(two.match).not.toBeNull();
    await Promise.all([one, two].map((m) => matches.finish(m.matchId, end())));
    expect(await rating(strong)).toMatchObject({ games: 2 });
  });
});

describe('leaderboard', () => {
  it('lists people and computer players together, best first', async () => {
    const { db, matches, start } = setup();
    // One of them has a rating from before the points had their own rules
    await db.write({ put: { pk: 'USER#a', sk: 'RATING#0000', userId: 'a', seasonId: 0, mu: 1500, sigma: 90, games: 40, wins: 25, points: 1660, rank: 'kammelhom' } as Item });
    await matches.finish((await start()).matchId, end());
    const season = (await matches.seasons.current())!;
    const board = await matches.board(season);
    // The other three have no rank yet
    expect(board).toHaveLength(CHARACTERS.length + 1);
    expect(board.map((r) => r.points)).toEqual([...board.map((r) => r.points)].sort((x, y) => y - x));
    expect(board.find((r) => r.userId === 'a')).toMatchObject({ games: 41, wins: 26 });
    expect(board.find((r) => r.userId === 'a')!.points).toBeGreaterThan(1400);
  });

  it('puts a person above a computer player with the same points', async () => {
    const { db, matches } = setup();
    const season = (await matches.seasons.current())!;
    const rival = `bot:${CHARACTERS[0].id}`;
    const { points } = computerRating(rival);
    await db.write({ put: { pk: 'USER#a', sk: 'RATING#0000', gpk: 'LADDER#0', gsk: String(1_000_000 + points).padStart(8, '0'), ...newRating(), userId: 'a', seasonId: 0, points, games: 9, ratingVersion: 2 } as Item });
    const same = (await matches.board(season)).filter((r) => r.points === points).map((r) => r.userId);
    expect(same[0]).toBe('a');
    expect(same).toContain(rival);
  });
});
