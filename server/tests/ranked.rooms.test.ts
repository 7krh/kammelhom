import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chooseBotAction, createClientView, createMatchState, playCard, placeBid, startMatch, type BoardRow, type League, type LeagueRow, type RankedOverview, type Seat,
} from '@kammelhom/engine';
import { createKammelhomServer, type KammelhomServerInstance } from '../src/app.js';
import { config } from '../src/config.js';
import type { MatchItem } from '../src/ranked/matches.js';
import { noTally } from '../src/ranked/points.js';
import { QUEUE } from '../src/ranked/queueState.js';
import { CONTEST } from '../src/rooms/contestRules.js';
import { makeBot } from '../src/rooms/seats.js';
import { buildBotView } from '../src/rooms/views.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { ask, sleep } from './helpers.js';
import { connectAs, finishNow, newMember, playRanked, sit, type Contestant } from './rankedHelpers.js';

const SEATS: Seat[] = [0, 1, 2, 3];
const usual = { ...CONTEST };
const { fillMs } = QUEUE;
let db: MemoryDb;
let server: KammelhomServerInstance;
let url: string;
let sockets: Contestant[];

beforeEach(async () => {
  db = new MemoryDb();
  sockets = [];
  server = createKammelhomServer({ db });
  await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
});
afterEach(async () => {
  Object.assign(CONTEST, usual);
  QUEUE.fillMs = fillMs;
  sockets.forEach((c) => c.socket.disconnect());
  await server.close();
});

const enter = async (id: string, played?: number) => {
  const c = await connectAs(url, await newMember(db, id, played), id);
  sockets.push(c);
  return c;
};
const again = async (old: Contestant) => {
  const c = await connectAs(url, old.session, old.id);
  c.start = old.start;
  sockets.push(c);
  return c;
};
const four = async () => playRanked(await Promise.all(['a', 'b', 'c', 'd'].map((id) => enter(id))));
const roomOf = (c: Contestant) => server.roomManager.rooms.get(c.start!.roomId)!;
const matchOf = (c: Contestant) => db.get<MatchItem>({ pk: `MATCH#${c.start!.matchId}`, sk: 'MATCH' });
const outcomes = (players: Contestant[]) => players.map((p) => p.results[0]?.outcome);
const get = async <T>(path: string, c?: Contestant, init: RequestInit = {}) => {
  const res = await fetch(`${url}/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(c && { Authorization: `Bearer ${c.session}` }) },
  });
  return (await res.json()) as T & { ok: boolean; code?: string };
};
/** As if a first card had been played. */
const pretendPlayed = (c: Contestant) => {
  const { round } = roomOf(c).state;
  round!.currentTrick = [{ seat: 0, card: round!.hands[0][0] }] as never;
};

describe('the ranked queue', () => {
  it('says why someone may not play', async () => {
    const guest = await connectAs(url, ((await (await fetch(`${url}/api/session`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"client":"activity"}',
    })).json()) as { session: string }).session, 'guest');
    sockets.push(guest);
    expect(await ask(guest.socket, 'queue:join', {})).toEqual({ ok: false, code: 'SIGN_IN_REQUIRED' });
    expect(await ask((await enter('new', 0)).socket, 'queue:join', {})).toEqual({ ok: true });

    const late = await enter('late');
    const until = await server.roomManager.ranked.matches.declined('late');
    expect(await ask(late.socket, 'queue:join', {})).toEqual({ ok: false, code: 'COOLDOWN', retryAt: until });
    expect(await get<RankedOverview>('/ranked', late)).toMatchObject({ cannotPlay: { code: 'COOLDOWN', retryAt: until } });
  });

  it('shows the wait, survives a new connection, and can be left for free', async () => {
    const a = await enter('a');
    expect(await ask(a.socket, 'queue:join', {})).toEqual({ ok: true });
    await vi.waitFor(() => expect(a.status).toMatchObject({ searching: 1 }));
    a.socket.disconnect();
    const back = await again(a);
    await vi.waitFor(() => expect(back.status).toEqual(a.status), { timeout: 3000 });
    await ask(back.socket, 'queue:join', {});
    await ask(back.socket, 'queue:leave');
    await vi.waitFor(() => expect(back.status).toBeNull());
    expect(await ask(back.socket, 'queue:join', {})).toEqual({ ok: true });
  });

  it('punishes only the one who declines', async () => {
    const all = await Promise.all(['a', 'b', 'c', 'd'].map((id) => enter(id)));
    for (const c of all) await ask(c.socket, 'queue:join', {});
    await vi.waitFor(() => all.forEach((c) => expect(c.offer).toBeTruthy()), { timeout: 5000 });
    expect(JSON.stringify(all.map((c) => [c.offer, c.status]))).not.toContain('name-of');
    const since = all[1].status!.waitingSince;
    await ask(all[0].socket, 'queue:answer', { offerId: all[0].offer!.offerId, accept: false });
    await vi.waitFor(() => all.forEach((c) => expect(c.news).toHaveLength(1)));
    expect(all[0].news[0][1]).toEqual({ reason: 'declined', backInQueue: false });
    expect(all[1].news[0][1]).toEqual({ reason: 'other_declined', backInQueue: true });
    expect(all[1]).toMatchObject({ offer: null, status: { waitingSince: since } });
    expect(await ask(all[0].socket, 'queue:join', {})).toMatchObject({ code: 'COOLDOWN' });
  });
});

describe('a ranked table', () => {
  it('is closed to everyone else, and to everything that would change the match', async () => {
    const players = await four();
    const [p] = players;
    const ctx = roomOf(p);
    const stranger = await enter('stranger');
    for (const how of [{}, { spectate: true }, { settings: {} }]) {
      expect(await ask(stranger.socket, 'room:join', { roomId: p.start!.roomId, ...how })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    }
    expect(await ask(stranger.socket, 'rooms:list')).toEqual([]);
    expect(ctx.state.settings).toMatchObject({ targetScore: 152, turnTimeoutSec: 15, ruleMode: 'qayd' });
    expect(p.meta).toMatchObject({ contest: { kind: 'ranked', matchId: p.start!.matchId } });
    expect(p.view!.players[1].name).toBe(`name-of-${players[1].id}`);

    const { commitment } = ctx.shuffle;
    p.socket.emit('game:start');
    p.socket.emit('game:toggle_auto_play');
    p.socket.emit('room:update_settings', { targetScore: 1 });
    p.socket.emit('room:switch_seat', 1);
    expect(await ask(p.socket, 'chat:send', 'معي إكة')).toMatchObject({ ok: false });
    p.socket.emit('emote:send', 'كفو! 👏');
    await vi.waitFor(() => expect(p.view!.callouts).toMatchObject([{ emote: 'clap' }]));
    p.socket.emit('emote:send', 'coffee');
    await vi.waitFor(() => expect(p.view!.callouts).toMatchObject([{ emote: 'coffee', text: 'تقهوى' }]));
    expect([ctx.shuffle.commitment, ctx.autoPlaySeats.size, ctx.state.settings.targetScore]).toEqual([commitment, 0, 152]);

    // Another table would mean abandoning this one, so it is refused
    expect(await ask(p.socket, 'room:join', { settings: {} })).toMatchObject({ ok: false, code: 'IN_MATCH' });
    expect(await ask(p.socket, 'queue:join', {})).toMatchObject({ ok: false, code: 'IN_MATCH' });
    expect(await ask(p.socket, 'account:sync', { displayName: 'x' })).toMatchObject({ activeRoomId: p.start!.roomId });

    finishNow(server.roomManager, ctx, 170, 60);
    await vi.waitFor(() => expect(outcomes(players)).toEqual(['win', 'loss', 'win', 'loss']));
    expect(p.results[0]).toMatchObject({ pointsBefore: 0, pointsAfter: 0, rankBefore: null, rankAfter: null, placementsLeft: 4 });
    expect(await ask(p.socket, 'chat:send', 'لعب حلو')).toMatchObject({ ok: true });
    p.socket.emit('game:start'); // no rematch
    await sleep(100);
    expect(ctx.state.phase).toBe('match_over');
    expect(await get('/ranked/history', p)).toMatchObject({ matches: [{ outcome: 'win', pointsBefore: 0 }] });
    // Friendly totals stay friendly
    expect((await server.roomManager.accounts.get(p.id))!.stats.played).toBe(3);
  });

  it('lets a leaver lose and not come back, and keeps the seat from strangers', async () => {
    const players = await four();
    const [p0, p1] = players;
    pretendPlayed(p0);
    roomOf(p0).strength[p0.id] = 1380;
    await ask(p0.socket, 'room:leave');
    // A computer player as good as they were, and not one of those at the table
    await vi.waitFor(() => expect(p1.view!.players[0]).toMatchObject({ isBot: true, level: 5, avatarUrl: expect.stringMatching(/faces/) }));
    const stranger = await enter('stranger');
    for (const who of [p0, stranger]) {
      expect(await ask(who.socket, 'room:join', { roomId: p0.start!.roomId })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    }
    expect(await ask(p0.socket, 'queue:join', {})).toMatchObject({ code: 'IN_MATCH' });
    expect(await ask(p1.socket, 'player:report', { seat: 0, reason: 'left' })).toEqual({ ok: true });
    expect(await ask(p1.socket, 'player:report', { seat: 1, reason: 'left' })).toMatchObject({ code: 'NOT_ALLOWED' });
    const reports = await db.queryIndex('REPORTS');
    expect(reports.items).toMatchObject([{ by: p1.id, about: p0.id, reason: 'left', table: p0.start!.matchId }]);

    finishNow(server.roomManager, roomOf(p0), 160, 20); // the bot won for them
    await vi.waitFor(() => expect(outcomes(players)).toEqual(['left', 'loss', 'win', 'loss']));
    expect((await matchOf(p0))!.players[0].userId).toBe(p0.id); // not the computer player who took over
    expect(await ask(p0.socket, 'queue:join', {})).toMatchObject({ code: 'COOLDOWN' });
  });

  it('is void when someone leaves before the first card, and only they lose', async () => {
    const players = await four();
    await ask(players[2].socket, 'room:leave');
    await vi.waitFor(() => expect(outcomes(players)).toEqual(['void', 'void', 'left', 'void']));
    expect(players[0].view).toMatchObject({ phase: 'match_over', winnerTeam: null });
    expect(await ask(players[0].socket, 'queue:join', {})).toEqual({ ok: true });
  });

  it('keeps the seat of someone who drops, but not for ever', async () => {
    Object.assign(CONTEST, { awayMs: 2500 });
    const players = await four();
    pretendPlayed(players[0]);
    players[0].socket.disconnect();
    players[1].socket.disconnect();
    await vi.waitFor(() => expect(players[2].view!.players[0].connected).toBe(false));
    const back = await again(players[0]);
    await sit(back);
    await vi.waitFor(() => expect(players[2].view!.players[1].isBot).toBe(true), { timeout: 5000 });
    expect(players[2].view!.players[0]).toMatchObject({ isBot: false, connected: true });
    expect(roomOf(back).leftSeats.get(players[1].id)).toBe(1);
  });

  it('adds up many short absences', async () => {
    Object.assign(CONTEST, { awayTotalMs: 500 });
    const players = await four();
    pretendPlayed(players[0]);
    roomOf(players[0]).away[0]!.totalMs = 400;
    players[0].socket.disconnect();
    await vi.waitFor(() => expect(players[2].view!.players[0].isBot).toBe(true), { timeout: 5000 });
  });

  it('is void for everyone when most of the table drops at once', async () => {
    Object.assign(CONTEST, { outageWaitMs: 300 });
    const players = await four();
    pretendPlayed(players[0]);
    for (const p of players.slice(1)) p.socket.disconnect();
    await vi.waitFor(async () => expect(await matchOf(players[0])).toMatchObject({ status: 'void' }), { timeout: 5000 });
    expect((await matchOf(players[0]))!.players.map((p) => p.change!.outcome)).toEqual(['void', 'void', 'void', 'void']);
  });

  it('ends by itself when nobody presses anything', { timeout: 60_000 }, async () => {
    Object.assign(CONTEST, { roundPauseMs: 100, awayMs: 1e9, awayTotalMs: 1e9, firstTurnMs: 100 });
    const players = await four();
    const ctx = roomOf(players[0]);
    ctx.state.settings.turnTimeoutSec = 0.02;
    Object.assign(ctx.state, { scoreUs: 153, scoreThem: 80 });
    ctx.decision = {};
    server.roomManager.turns.resume(ctx);
    await vi.waitFor(() => expect(players.every((p) => p.results.length === 1)).toBe(true), { timeout: 55_000 });
    expect(await matchOf(players[0])).toMatchObject({ status: 'finished' });
  });
});

describe('computer players in ranked', () => {
  it('fill the table of someone who is alone, play for points and are marked', { timeout: 60_000 }, async () => {
    QUEUE.fillMs = 200;
    const a = await enter('a');
    await ask(a.socket, 'queue:join', {});
    await vi.waitFor(() => expect(a.offer).toMatchObject({ accepted: 3 }), { timeout: 5000 });
    await ask(a.socket, 'queue:answer', { offerId: a.offer!.offerId, accept: true });
    await vi.waitFor(() => expect(a.start).toBeTruthy(), { timeout: 5000 });
    await sit(a);
    const ctx = roomOf(a);
    const me = a.start!.seat;
    const computers = SEATS.filter((s) => s !== me);
    for (const s of computers) expect(a.view!.players[s]).toMatchObject({ isBot: true, level: expect.any(Number) });
    expect(ctx.starters).toEqual({ [me]: 'a' });
    expect(ctx.strength).toEqual({ a: 1000 });
    expect(await ask(a.socket, 'player:report', { seat: computers[0], reason: 'bot' })).toMatchObject({ code: 'NOT_FOUND' });

    // My own cards are judged when I play them
    await vi.waitFor(async () => {
      const { round, phase } = a.view!;
      if (phase !== 'playing' && round?.turnSeat === me) {
        const d = chooseBotAction(buildBotView(ctx.state, me), me);
        if (d.kind === 'bid') await ask(a.socket, 'game:bid', { action: d.action, suit: d.suit });
        else if (d.kind === 'double') await ask(a.socket, 'game:double', { action: d.action, openMode: d.openMode });
      }
      if (phase === 'playing' && round?.turnSeat === me && !a.meta!.trickReveal) {
        const d = chooseBotAction(buildBotView(ctx.state, me), me);
        if (d.kind === 'play') await ask(a.socket, 'game:play_card', { cardId: d.cardId });
        if (d.kind === 'declare_projects') await ask(a.socket, 'game:play_card', { cardId: round.myHand[0].id });
      }
      expect(ctx.judged[me]).toBeTruthy();
    }, { timeout: 50_000, interval: 60 });

    Object.assign(ctx.judged, { [me]: { play: [1, 30], help: [0, 5] } });
    finishNow(server.roomManager, ctx, me % 2 ? 60 : 170, me % 2 ? 170 : 60);
    await vi.waitFor(() => expect(outcomes([a])).toEqual(['win']));
    expect(a.results[0]).toMatchObject({ quality: 99, placementsLeft: 4 });
    const { rows } = await get<{ rows: BoardRow[] }>('/ranked/board?season=0', a);
    expect(rows[0]).toMatchObject({ level: 5, rank: 'kammelhom', avatarUrl: expect.stringMatching(/faces/) });
    expect(await get('/ranked/history', a)).toMatchObject({ matches: [{ quality: 99, placement: true }] });
  });

  it('count leaving them as one of the first five matches, and as a loss', async () => {
    QUEUE.fillMs = 200;
    const a = await enter('a');
    await ask(a.socket, 'queue:join', {});
    await vi.waitFor(() => expect(a.offer).toMatchObject({ accepted: 3 }), { timeout: 5000 });
    await ask(a.socket, 'queue:answer', { offerId: a.offer!.offerId, accept: true });
    await vi.waitFor(() => expect(a.start).toBeTruthy(), { timeout: 5000 });
    await sit(a);
    await ask(a.socket, 'room:leave');
    await vi.waitFor(async () =>
      expect(await get('/ranked', a)).toMatchObject({ me: { games: 1, wins: 0, placementsLeft: 4 }, cannotPlay: { code: 'COOLDOWN' } }));
  });
});

describe('what a substitute may see', () => {
  it('is never more than its own seat, and leads to the same moves', () => {
    let moves = 0;
    for (let n = 0; n < 60; n++) {
      const state = createMatchState('T', { 0: makeBot(0), 1: makeBot(1), 2: makeBot(2), 3: makeBot(3) }, { ruleMode: 'qayd', enableDeckCut: false });
      startMatch(state);
      for (let i = 0; i < 80 && state.phase !== 'round_over'; i++) {
        const seat = state.round!.turnSeat;
        for (const s of SEATS) {
          const seen = JSON.stringify(buildBotView(state, s).round);
          const known = JSON.stringify(createClientView(state, s).round);
          for (const other of SEATS.filter((o) => o !== s)) {
            for (const { id } of state.round!.hands[other]) {
              if (seen.includes(`"${id}"`)) expect(known, `${id} of seat ${other} for ${s}`).toContain(`"${id}"`);
            }
          }
        }
        const decision = chooseBotAction(state, seat);
        expect(chooseBotAction(buildBotView(state, seat), seat)).toEqual(decision);
        moves += 1;
        if (decision.kind === 'bid') expect(placeBid(state, seat, decision.action, decision.suit).ok).toBe(true);
        else if (decision.kind === 'play') playCard(state, seat, decision.cardId, { declareEkka: decision.declareEkka });
        else break; // projects, Sawa and Qayd: enough seen of this deal
      }
    }
    expect(moves).toBeGreaterThan(500);
  });
});

describe('ranked pages', () => {
  it('serves the overview, board and seasons, and lets only admins plan', async () => {
    const [boss, a, b] = [await enter('boss'), await enter('a'), await enter('b')];
    const guest = await get<RankedOverview>('/ranked');
    expect(guest).toMatchObject({ season: { id: 0, test: true }, me: null, cannotPlay: { code: 'SIGN_IN_REQUIRED' }, opensAt: null });
    expect(guest.lines).toHaveLength(8);

    for (const [c, points] of [[a, 9210], [b, 9210], [boss, 9000]] as const) {
      await db.write({ put: { pk: `USER#${c.id}`, sk: 'RATING#0000', gpk: 'LADDER#0', gsk: String(1_000_000 + points).padStart(8, '0'),
        ...{ userId: c.id, seasonId: 0, mu: 1000, sigma: 250, points, games: 12, wins: 6, streak: 0, shield: true, lastAt: Date.now(), tally: noTally(), best: 0, ratingVersion: 2 } } });
    }
    const board = await get<{ rows: unknown[] }>('/ranked/board?season=0', b);
    expect(board.rows.slice(0, 3)).toMatchObject([{ place: 1, points: 9210 }, { place: 1, points: 9210 }, { place: 3, name: 'name-of-boss', me: false }]);
    const second = await get<{ rows: unknown[]; next?: string }>('/ranked/board?season=0&after=50', b);
    expect([board.rows.length, second.rows.length, second.next]).toEqual([50, 50, undefined]);
    expect(await get('/ranked/board?season=0&after=100', b)).toMatchObject({ rows: [] });
    expect(await get<RankedOverview>('/ranked', boss)).toMatchObject({ me: { place: 3 } });
    expect(await get<RankedOverview>('/ranked', await enter('new'))).toMatchObject({ me: { points: 0, rank: null, placementsLeft: 5, place: null, skills: { play: null } }, cannotPlay: null });
    expect(await get('/ranked/board?season=9')).toMatchObject({ code: 'NOT_FOUND' });
    expect(await get('/ranked/history')).toMatchObject({ code: 'SIGN_IN_REQUIRED' });

    const { seasons } = await get<{ seasons: { endsAt: number }[] }>('/ranked/seasons');
    const plan = { name: 'موسم الشتاء', startsAt: seasons[0].endsAt, endsAt: seasons[0].endsAt + 1e9 };
    const post = (c: Contestant) => get('/admin/seasons', c, { method: 'POST', body: JSON.stringify(plan) });
    expect(await post(a)).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    config.adminUserIds.add('boss');
    expect(await post(boss)).toMatchObject({ ok: true, season: { id: 1, name: 'موسم الشتاء', test: false } });
    expect(await post(boss)).toMatchObject({ ok: false, code: 'INVALID' });
    const rename = (body: object) => get('/admin/seasons/0', boss, { method: 'PATCH', body: JSON.stringify(body) });
    expect(await rename({ name: 'تجربة' })).toMatchObject({ ok: true, season: { name: 'تجربة' } });
    expect(await rename({ startsAt: 5 })).toMatchObject({ code: 'INVALID' });
    expect(await rename({ endsAt: 'soon' })).toMatchObject({ code: 'INVALID' });
    config.adminUserIds.delete('boss');
  });
});

describe('a table of a season players made', () => {
  it('lets only members in, keeps its rules, and counts each match once', async () => {
    const members = await Promise.all(['a', 'b', 'c', 'd'].map((id) => enter(id)));
    const outsider = await enter('x');
    const now = Date.now();
    const { league } = await get<{ league: League }>('/leagues', members[0], {
      method: 'POST',
      body: JSON.stringify({
        name: 'الديوانية', startsAt: now, endsAt: now + 7 * 86_400_000, maxMembers: 8,
        rules: { ruleMode: 'guided', turnTimeoutSec: 30, targetScore: 152 }, points: { win: 3, loss: 0, kabootBonus: 1 },
      }),
    });
    for (const m of members.slice(1)) {
      expect(await get('/leagues/join', m, { method: 'POST', body: JSON.stringify({ code: league.code }) })).toMatchObject({ ok: true });
    }
    expect(await ask(outsider.socket, 'room:join', { leagueId: league.id })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    const opened = await ask<{ roomId: string }>(members[0].socket, 'room:join', { leagueId: league.id, settings: { targetScore: 1 } });
    const { roomId } = opened;
    for (const how of [{}, { spectate: true }]) {
      expect(await ask(outsider.socket, 'room:join', { roomId, ...how })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    }
    expect(await ask(outsider.socket, 'rooms:list')).toMatchObject([{ roomId, isPrivate: true, contest: { kind: 'league', name: 'الديوانية' } }]);
    for (const m of members.slice(1)) expect(await ask(m.socket, 'room:join', { roomId })).toMatchObject({ ok: true });
    members[0].socket.emit('room:update_settings', { targetScore: 1 });

    const ctx = server.roomManager.rooms.get(roomId)!;
    const wins = async () => (await get<{ rows: LeagueRow[] }>(`/leagues/${league.id}`, members[0])).rows.map((r) => [r.played, r.wins]).sort();
    for (const played of [1, 2]) {
      expect(await ask(members[0].socket, 'game:start')).toEqual({ ok: true });
      expect(ctx.state.settings).toMatchObject({ targetScore: 152, ruleMode: 'guided', turnTimeoutSec: 30 });
      // Leaving a match that is being lost saves nobody
      if (played === 2) await ask(members[3].socket, 'room:leave');
      finishNow(server.roomManager, ctx, 160, 100);
      await vi.waitFor(async () => expect(await wins()).toEqual([[played, 0], [played, 0], [played, played], [played, played]]));
      await vi.waitFor(() => expect(ctx.contestRecorded).toBe(true));
    }

    // Out of the league: no further match with them
    expect(await ask(members[3].socket, 'room:join', { roomId })).toMatchObject({ ok: true });
    await get(`/leagues/${league.id}/leave`, members[3], { method: 'POST' });
    expect(await ask(members[0].socket, 'game:start')).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  });
});
