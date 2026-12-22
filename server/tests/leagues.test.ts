import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { League, NewLeague, Seat } from '@kammelhom/engine';
import { Leagues, type Answer, type Player } from '../src/leagues/leagues.js';
import { DAY_MS, LIMITS } from '../src/leagues/parse.js';
import { createLeagueRouter, type LeagueUser } from '../src/leagues/routes.js';
import { newProfile } from '../src/store/accounts.js';
import type { Db, Item } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';

const START = Date.UTC(2027, 0, 10, 12);
const HOUR = 3_600_000;

/** Answers late and in a random order, as a database over the network does. */
class SlowDb extends MemoryDb {
  private async wait() {
    for (let i = Math.floor(Math.random() * 6); i >= 0; i--) await new Promise((ok) => setImmediate(ok));
  }
  override async get<T extends Item>(...a: Parameters<Db['get']>): Promise<T | null> {
    await this.wait();
    return super.get<T>(...a);
  }
  override async write(...a: Parameters<Db['write']>): Promise<boolean> {
    expect(a.length).toBeLessThanOrEqual(100);
    await this.wait();
    return super.write(...a);
  }
}

let db: SlowDb;
let leagues: Leagues;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  db = new SlowDb();
  leagues = new Leagues(db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const player = (id: string): Player => ({ id, name: `name ${id}` });
const wanted = (over: object = {}): NewLeague => ({
  name: 'دوري الديوانية',
  startsAt: Date.now(),
  endsAt: Date.now() + 30 * DAY_MS,
  rules: { ruleMode: 'qayd', turnTimeoutSec: 15, targetScore: 152 },
  points: { win: 3, loss: 0, kabootBonus: 1 },
  maxMembers: 8,
  ...over,
});
function ok<T>(answer: Answer<T>): T {
  expect(answer).toMatchObject({ ok: true });
  return answer as T;
}
const code = (answer: Answer) => (answer.ok ? 'ok' : answer.code);

async function make(ids: string[], over: object = {}): Promise<League> {
  const { league } = ok(await leagues.create(player(ids[0]), wanted(over)));
  for (const id of ids.slice(1)) {
    later(1000);
    ok(await leagues.join(player(id), league.code));
  }
  return league;
}
const seats = (a: string, b: string, c: string, d: string): Record<Seat, string> => ({ 0: a, 1: b, 2: c, 3: d });
const abcd = seats('a', 'b', 'c', 'd');
const play = (id: string, match: string, winner: 'us' | 'them' = 'us', players = abcd, kaboots = { us: 0, them: 0 }) =>
  leagues.record(id, match, players, winner, winner === 'us' ? { us: 160, them: 90 } : { us: 90, them: 160 }, kaboots);
const table = async (user: string, id: string) => ok(await leagues.get(user, id));
const short = async (user: string, id: string) =>
  (await table(user, id)).rows.map((r) => [r.place, r.name, r.points, r.played, r.wins]);
const stored = async (id: string) => (await db.query(`LEAGUE#${id}`)).items;

describe('making a season', () => {
  it('returns it, lists it and shows it to its members only', async () => {
    const league = await make(['a', 'b']);
    expect(league).toMatchObject({ mine: true, ownerName: 'name a', members: 1, status: 'active' });
    expect(league.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect((await leagues.list('b')).leagues).toMatchObject([{ id: league.id, mine: false, ownerName: 'name a', members: 2 }]);
    expect(code(await leagues.get('stranger', league.id))).toBe('NOT_FOUND');
    expect(code(await leagues.get('a', 'x'.repeat(5000)))).toBe('NOT_FOUND');
    expect((await leagues.list('stranger')).leagues).toEqual([]);
  });

  it('never shows account ids', async () => {
    const league = await make(['account-1', 'account-2', 'account-3', 'account-4']);
    await play(league.id, 'm', 'us', seats('account-1', 'account-2', 'account-3', 'account-4'));
    const text = JSON.stringify([await leagues.get('account-1', league.id), await leagues.list('account-2')]);
    expect(text.replaceAll('name account-', '')).not.toContain('account-');
  });

  const rules = wanted().rules;
  it.each<[string, object]>([
    ['no name', { name: undefined }],
    ['short name', { name: ' x ' }],
    ['invisible name', { name: '\u200b\u200d\u200d\u200d' }],
    ['long name', { name: 'x'.repeat(31) }],
    ['under a day', { endsAt: START + DAY_MS - 1 }],
    ['over a year', { endsAt: START + 367 * DAY_MS }],
    ['too far ahead', { startsAt: START + 91 * DAY_MS, endsAt: START + 100 * DAY_MS }],
    ['started long ago', { startsAt: START - 3 * DAY_MS }],
    ['date as text', { endsAt: '2027-02-01' }],
    ['date not a number', { startsAt: NaN }],
    ['unknown rule mode', { rules: { ...rules, ruleMode: 'x' } }],
    ['unknown turn time', { rules: { ...rules, turnTimeoutSec: 20 } }],
    ['target score too high', { rules: { ...rules, targetScore: 5000 } }],
    ['target score not whole', { rules: { ...rules, targetScore: 152.5 } }],
    ['no rules', { rules: null }],
    ['half points', { points: { win: 1.5, loss: 0, kabootBonus: 0 } }],
    ['huge points', { points: { win: 1000, loss: 0, kabootBonus: 0 } }],
    ['loss as good as a win', { points: { win: 2, loss: 2, kabootBonus: 0 } }],
    ['three members', { maxMembers: 3 }],
    ['65 members', { maxMembers: 65 }],
  ])('refuses: %s', async (_what, over) => {
    expect(code(await leagues.create(player('a'), wanted(over)))).toBe('INVALID');
  });

  it('refuses things that are not a season at all', async () => {
    for (const input of [undefined, null, 'x', 5, [], {}]) expect(code(await leagues.create(player('a'), input))).toBe('INVALID');
  });

  it('allows 5 running seasons, also when all are asked for at once', async () => {
    const answers = await Promise.all(Array.from({ length: 9 }, () => leagues.create(player('a'), wanted({ endsAt: START + 2 * DAY_MS }))));
    expect(answers.map(code).sort()).toEqual([...Array(4).fill('LIMIT'), ...Array(5).fill('ok')]);
    later(3 * DAY_MS);
    ok(await leagues.create(player('a'), wanted()));
    expect((await leagues.list('a')).leagues).toHaveLength(6);
  });
});

describe('joining', () => {
  it('takes the code in any spelling, and twice changes nothing', async () => {
    const league = await make(['a']);
    const typed = ` ${league.code.slice(0, 4).toLowerCase()}-${league.code.slice(4)} `;
    expect(ok(await leagues.join(player('b'), typed)).league.members).toBe(2);
    expect(ok(await leagues.join(player('b'), league.code)).league.members).toBe(2);
    for (const wrong of ['AAAAAAAA', '', null, 7, {}, 'x'.repeat(9000)]) {
      expect(code(await leagues.join(player('c'), wrong))).toBe('NOT_FOUND');
    }
  });

  it('gives the last place to one player only', async () => {
    const league = await make(['a', 'b', 'c'], { maxMembers: 4 });
    const answers = await Promise.all(['d', 'e', 'f', 'g'].map((id) => leagues.join(player(id), league.code)));
    expect(answers.map(code).sort()).toEqual(['FULL', 'FULL', 'FULL', 'ok']);
    const { rows, league: now } = await table('a', league.id);
    expect([rows.length, now.members]).toEqual([4, 4]);
  });

  it('counts one player who presses twice once', async () => {
    const league = await make(['a']);
    const answers = await Promise.all([1, 2, 3].map(() => leagues.join(player('b'), league.code)));
    expect(answers.map(code)).toEqual(['ok', 'ok', 'ok']);
    expect((await table('a', league.id)).league.members).toBe(2);
  });

  it('allows 20 running seasons', async () => {
    const codes: string[] = [];
    for (let i = 0; i < 21; i++) codes.push((await make([`owner${i}`])).code);
    for (const c of codes.slice(0, 20)) ok(await leagues.join(player('x'), c));
    expect(code(await leagues.join(player('x'), codes[20]))).toBe('LIMIT');
    const [first] = (await leagues.list('x')).leagues;
    ok(await leagues.leave('x', first.id));
    ok(await leagues.join(player('x'), codes[20]));
  });

  it('is over when the season is', async () => {
    const league = await make(['a']);
    later(31 * DAY_MS);
    expect(code(await leagues.join(player('b'), league.code))).toBe('ENDED');
  });
});

describe('results', () => {
  it('counts one result once, sent 20 times at once by several servers', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    const servers = Array.from({ length: 20 }, () => new Leagues(db));
    await Promise.all(servers.map((s) => s.record(league.id, 'm1', abcd, 'them', { us: 90, them: 160 }, { us: 1, them: 2 })));
    const { rows, matches } = await table('a', league.id);
    expect(rows.map((r) => [r.place, r.name, r.points, r.played, r.wins, r.kaboots, r.me])).toEqual([
      [1, 'name b', 5, 1, 1, 2, false],
      [1, 'name d', 5, 1, 1, 2, false],
      [3, 'name a', 1, 1, 0, 1, true],
      [3, 'name c', 1, 1, 0, 1, false],
    ]);
    expect(matches).toEqual([{ endedAt: Date.now(), winners: ['name b', 'name d'], losers: ['name a', 'name c'], score: [160, 90] }]);
  });

  it('loses nothing when different matches end at once', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    await Promise.all(Array.from({ length: 8 }, (_, i) => play(league.id, `m${i}`)));
    expect((await short('a', league.id))[0]).toEqual([1, 'name a', 24, 8, 8]);
  });

  it('counts only matches between four different members', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    await play(league.id, 'm1', 'us', seats('a', 'b', 'c', 'stranger'));
    await play(league.id, 'm2', 'us', seats('a', 'b', 'a', 'd'));
    await play('AAAAAAAAAAAA', 'm3');
    expect((await table('a', league.id)).matches).toEqual([]);
  });

  it('sorts by points, wins, fewer matches, then who was first', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const league = await make(ids, { points: { win: 2, loss: 1, kabootBonus: 0 } });
    await play(league.id, 'm1', 'us', seats('a', 'b', 'c', 'd')); // a c 2, b d 1
    later(HOUR);
    await play(league.id, 'm2', 'us', seats('e', 'b', 'f', 'd')); // e f 2 but later, b d 2 without a win
    expect(await short('a', league.id)).toEqual([
      [1, 'name a', 2, 1, 1],
      [1, 'name c', 2, 1, 1],
      [3, 'name e', 2, 1, 1],
      [3, 'name f', 2, 1, 1],
      [5, 'name b', 2, 2, 0],
      [5, 'name d', 2, 2, 0],
      [7, 'name g', 0, 0, 0],
      [7, 'name h', 0, 0, 0],
    ]);
  });

  it('puts fewer matches first when points and wins are equal', async () => {
    const league = await make(['a', 'b', 'c', 'd', 'e', 'f'], { points: { win: 3, loss: 0, kabootBonus: 0 } });
    await play(league.id, 'm1', 'us', seats('a', 'b', 'c', 'd'));
    await play(league.id, 'm2', 'them', seats('a', 'e', 'b', 'f')); // a now has two matches, c one
    const names = (await short('a', league.id)).map(([, name]) => name);
    expect(names.indexOf('name c')).toBeLessThan(names.indexOf('name a'));
  });

  it('shows the last 20 matches, newest first, and names as they are now', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    for (let i = 0; i < 22; i++) {
      later(60_000);
      if (i === 21) await db.write({ put: newProfile('a', 'new name') });
      await play(league.id, `m${i}`);
    }
    const { matches } = await table('b', league.id);
    expect(matches).toHaveLength(LIMITS.lastMatches);
    expect(matches[0].endedAt).toBe(Date.now());
    expect(matches[19].winners).toEqual(['new name', 'name c']);
  });

  it('lets the last matches finish after the end, but not start', async () => {
    const league = await make(['a', 'b', 'c', 'd'], { startsAt: START + DAY_MS });
    expect(await leagues.forTable(league.id, 'a')).toBeNull();
    await play(league.id, 'early');
    vi.setSystemTime(league.startsAt);
    expect(await leagues.forTable(league.id, 'a')).toEqual({ name: league.name, rules: league.rules });
    expect(await leagues.forTable(league.id, 'stranger')).toBeNull();
    vi.setSystemTime(league.endsAt);
    expect(await leagues.forTable(league.id, 'a')).toBeNull();
    vi.setSystemTime(league.endsAt + LIMITS.graceMs);
    await play(league.id, 'last');
    later(1);
    await play(league.id, 'too late');
    expect((await table('a', league.id)).matches).toHaveLength(1);
  });
});

describe('changing, leaving and removing', () => {
  it('lets only the owner rename, move the end, remove and delete', async () => {
    const league = await make(['a', 'b', 'c']);
    const { rows } = await table('b', league.id);
    const c = rows.find((r) => r.name === 'name c')!.memberId;
    for (const [user, expected] of [['b', 'NOT_ALLOWED'], ['stranger', 'NOT_FOUND']]) {
      expect(code(await leagues.change(user, league.id, { name: 'mine now' }))).toBe(expected);
      expect(code(await leagues.removeMember(user, league.id, c))).toBe(expected);
      expect(code(await leagues.delete(user, league.id))).toBe(expected);
    }
    expect(ok(await leagues.change('a', league.id, { name: ' new name ' })).league.name).toBe('new name');
    for (const bad of [null, {}, { name: 'x' }, { endsAt: 'x' }, { endsAt: START + 400 * DAY_MS }, { endsAt: START - DAY_MS }]) {
      expect(code(await leagues.change('a', league.id, bad))).toBe('INVALID');
    }
  });

  it('can end early, and then stays ended', async () => {
    const league = await make(['a', 'b']);
    later(2 * DAY_MS);
    expect(ok(await leagues.change('a', league.id, { endsAt: Date.now() - 1000 })).league.status).toBe('ended');
    expect(code(await leagues.change('a', league.id, { endsAt: Date.now() + DAY_MS }))).toBe('ENDED');
    ok(await leagues.change('a', league.id, { name: 'still renamed' }));
  });

  it('keeps members as long as the season when the end moves while someone joins', async () => {
    const league = await make(['a', 'b']);
    const endsAt = START + 200 * DAY_MS;
    await Promise.all([leagues.change('a', league.id, { endsAt }), leagues.join(player('c'), league.code), leagues.join(player('d'), league.code)]);
    vi.setSystemTime(endsAt + 89 * DAY_MS);
    const { rows, league: now } = await table('a', league.id);
    expect([rows.length, now.members]).toEqual([4, 4]);
  });

  it('keeps the results of who leaves and comes back', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    await play(league.id, 'm1');
    ok(await leagues.leave('b', league.id));
    expect((await short('a', league.id)).map((r) => r[1])).toEqual(['name a', 'name c', 'name d']);
    expect((await table('a', league.id)).matches[0].losers).toEqual(['name b', 'name d']);
    expect(await leagues.forTable(league.id, 'b')).toBeNull();
    expect((await leagues.list('b')).leagues).toEqual([]);
    ok(await leagues.join(player('b'), league.code));
    expect((await table('b', league.id)).rows.find((r) => r.me)).toMatchObject({ played: 1, wins: 0 });
  });

  it('counts the match of a player who left or was removed during it', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    ok(await leagues.leave('b', league.id));
    await play(league.id, 'm1');
    expect((await short('a', league.id))[0]).toEqual([1, 'name a', 3, 1, 1]);
  });

  it('keeps a removed player out', async () => {
    const league = await make(['a', 'b']);
    const { rows } = await table('a', league.id);
    const id = (name: string) => rows.find((r) => r.name === name)!.memberId;
    expect(code(await leagues.removeMember('a', league.id, id('name a')))).toBe('NOT_ALLOWED');
    ok(await leagues.removeMember('a', league.id, id('name b')));
    expect(code(await leagues.removeMember('a', league.id, id('name b')))).toBe('NOT_FOUND');
    expect(code(await leagues.join(player('b'), league.code))).toBe('NOT_ALLOWED');
    expect((await table('a', league.id)).league.members).toBe(1);
  });

  it('goes to the longest member when the owner leaves, and closes with the last', async () => {
    const league = await make(['a', 'b', 'c']);
    ok(await leagues.leave('a', league.id));
    expect((await table('c', league.id)).league).toMatchObject({ ownerName: 'name b', mine: false, members: 2 });
    await Promise.all([leagues.leave('b', league.id), leagues.leave('c', league.id)]);
    expect(await stored(league.id)).toEqual([]);
    expect(code(await leagues.join(player('x'), league.code))).toBe('NOT_FOUND');
    expect(await leagues.hasAny('a')).toBe(false);
  });

  it('deletes everything, also more than one transaction can hold', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    for (let i = 0; i < 120; i++) await play(league.id, `m${i}`);
    ok(await leagues.delete('a', league.id));
    expect(await stored(league.id)).toEqual([]);
    expect((await leagues.list('b')).leagues).toEqual([]);
    await play(league.id, 'late');
    expect(await stored(league.id)).toEqual([]);
  });
});

describe('after a while', () => {
  it('can be read for 90 days after the end', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    await play(league.id, 'm1');
    vi.setSystemTime(league.endsAt + 90 * DAY_MS - 1000);
    expect(await table('b', league.id)).toMatchObject({ league: { status: 'ended' }, matches: [{ score: [160, 90] }] });
    expect(await leagues.hasAny('b')).toBe(true);
    later(1000);
    expect(code(await leagues.get('b', league.id))).toBe('NOT_FOUND');
    expect((await leagues.list('b')).leagues).toEqual([]);
    expect(await leagues.hasAny('b')).toBe(false);
  });

  it('forgets a deleted player and leaves the others where they are', async () => {
    const league = await make(['a', 'b', 'c', 'd', 'e']);
    await play(league.id, 'm1');
    const before = await short('b', league.id);
    await leagues.forgetUser('a');
    const { league: now, rows, matches } = await table('b', league.id);
    expect(now).toMatchObject({ mine: true, members: 4 });
    expect(rows.map((r) => [r.place, r.name, r.points, r.played, r.wins])).toEqual(
      before.map((r) => (r[1] === 'name a' ? [r[0], '', ...r.slice(2)] : r))
    );
    expect(matches[0].winners).toEqual(['', 'name c']);
    expect(JSON.stringify(await stored(league.id))).not.toMatch(/MEMBER#a"|name a|"userId":"a"/);
    expect(await leagues.hasAny('a')).toBe(false);
    await leagues.forgetUser('a');
  });

  it('forgets players who had left, and seasons only they were in', async () => {
    const league = await make(['a', 'b', 'c', 'd']);
    const alone = await make(['b']);
    await play(league.id, 'm1');
    ok(await leagues.leave('b', league.id));
    expect(await leagues.hasAny('b')).toBe(true);
    await leagues.forgetUser('b');
    expect(await stored(alone.id)).toEqual([]);
    expect(JSON.stringify(await stored(league.id))).not.toContain('name b');
    expect((await table('a', league.id)).rows).toHaveLength(3);
  });
});

describe('over HTTP', () => {
  let server: http.Server;
  afterEach(() => server.close());

  async function start(source = leagues) {
    const app = express();
    app.use(express.json());
    const userOf = (req: express.Request): LeagueUser | null => {
      const id = req.get('x-user');
      return id ? { id, name: `name ${id}`, guest: id.startsWith('guest') } : null;
    };
    app.use('/api', createLeagueRouter(source, userOf));
    server = http.createServer(app);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return async (user: string, method: string, path: string, body?: unknown) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/leagues${path}`, {
        method,
        headers: { 'x-user': user, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as any };
    };
  }

  it('serves every address of the contract', async () => {
    const call = await start();
    expect(await call('guest-1', 'GET', '')).toEqual({ status: 401, body: { ok: false, code: 'SIGN_IN_REQUIRED' } });
    expect((await call('', 'GET', '')).status).toBe(401);
    expect(await call('a', 'POST', '', {})).toEqual({ status: 400, body: { ok: false, code: 'INVALID' } });

    const { league } = (await call('a', 'POST', '', wanted())).body;
    const at = `/${league.id}`;
    expect((await call('b', 'POST', '/join', { code: league.code })).body).toMatchObject({ ok: true, league: { members: 2 } });
    expect((await call('b', 'POST', '/join')).status).toBe(404);
    expect((await call('c', 'POST', '/join', { code: league.code })).status).toBe(200);
    expect((await call('b', 'GET', '')).body.leagues).toHaveLength(1);
    expect((await call('b', 'PATCH', at, { name: 'other' })).status).toBe(403);
    expect((await call('a', 'PATCH', at, { name: 'other' })).body.league.name).toBe('other');
    const { rows } = (await call('a', 'GET', at)).body;
    const c = rows.find((r: { name: string }) => r.name === 'name c').memberId;
    expect(await call('a', 'DELETE', `${at}/members/${c}`)).toEqual({ status: 200, body: { ok: true } });
    expect((await call('b', 'POST', `${at}/leave`)).body).toEqual({ ok: true });
    expect((await call('a', 'DELETE', at)).body).toEqual({ ok: true });
    expect((await call('a', 'GET', at)).status).toBe(404);
  });

  it('stops guessing codes, for that player only', async () => {
    const call = await start();
    for (let i = 0; i < 10; i++) expect((await call('a', 'POST', '/join', { code: 'AAAAAAAA' })).status).toBe(404);
    expect(await call('a', 'POST', '/join', { code: 'AAAAAAAA' })).toEqual({ status: 429, body: { ok: false, code: 'LIMIT' } });
    expect((await call('b', 'POST', '/join', { code: 'AAAAAAAA' })).status).toBe(404);
    expect((await call('a', 'GET', '')).status).toBe(200);
  });

  it('says so when the database does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'get').mockRejectedValue(new Error('down'));
    const call = await start();
    expect(await call('a', 'GET', '')).toEqual({ status: 503, body: { ok: false, code: 'UNAVAILABLE' } });
  });
});
