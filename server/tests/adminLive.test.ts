import type { AddressInfo } from 'node:net';
import { FOREVER, PLAY_MODES, type AdminHealth, type LiveGame, type SiteNotice, type SiteState, type StaffRole } from '@kammelhom/engine';
import { afterEach, expect, it, vi } from 'vitest';
import { createKammelhomServer } from '../src/app.js';
import { Sessions } from '../src/auth/sessions.js';
import { config } from '../src/config.js';
import { Leagues } from '../src/leagues/leagues.js';
import { MemoryBus, type Bus } from '../src/net/bus.js';
import { isFineName, isOneWord, setExtraWords, withoutBadWords } from '../src/net/words.js';
import type { RoomManager } from '../src/rooms/RoomManager.js';
import type { OnlineAnswer } from '../src/rooms/staffActions.js';
import { Accounts, type Profile } from '../src/store/accounts.js';
import { update } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { MemoryQueueStore } from '../src/store/queueStore.js';
import { MemoryTableStore } from '../src/store/tableStore.js';
import { ask, createClient } from './helpers.js';
import { connectAs, newMember, playRanked, type Contestant } from './rankedHelpers.js';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0).reverse()) await undo();
  config.ownerLogins.clear();
  config.developersOnly = false;
  setExtraWords([]);
});

/** Two servers that know each other. */
async function twoServers() {
  const db = new MemoryDb();
  const accounts = new Accounts(db, new Leagues(db));
  const [tables, queue, quick, bus] = [new MemoryTableStore(), new MemoryQueueStore(), new MemoryQueueStore(), new MemoryBus()];
  const start = async () => {
    const link = { up: true };
    const real = bus.connect();
    const cuttable: Bus = { ...real, listen: (id, receive) => real.listen(id, (m) => link.up && receive(m)) };
    const server = createKammelhomServer({ db, shared: { tables, queue, quick, bus: cuttable } });
    await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
    cleanups.push(() => server.close());
    return { rooms: server.roomManager, link, url: `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}` };
  };
  const [a, b] = [await start(), await start()];
  for (const s of [a, b]) s.rooms.broadcastRoomList();
  await vi.waitFor(() => {
    for (const s of [a, b]) expect((s.rooms as unknown as { cluster: { others: Map<string, unknown> } }).cluster.others.size).toBe(1);
  }, { timeout: 5000 });

  const player = async (at: { url: string }, id: string): Promise<Contestant> => {
    const c = await connectAs(at.url, await newMember(db, id), id);
    cleanups.push(() => c.socket.disconnect());
    return c;
  };
  const staff = async (role: StaffRole, id = `staff-${role}`) => {
    await newMember(db, id);
    const login = `discord:${id}`;
    if (role === 'owner') config.ownerLogins.add(login);
    else {
      await update<Profile>(db, { pk: `USER#${id}`, sk: 'PROFILE' }, (p) => p && { ...p, staff: { role, login, since: 0, by: 'x' } });
      expect((await accounts.get(id))?.staff?.role).toBe(role);
    }
    const token = await new Sessions(db, accounts).start(id, 'discord', true, undefined, { at: Date.now(), login });
    const call = async (method: string, path: string, body?: unknown, at = a) => {
      const headers = { Cookie: `session=${token}`, Origin: at.url, 'Content-Type': 'application/json' };
      const res = await fetch(`${at.url}/api/admin${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return (await res.json()) as any;
    };
    return Object.assign(call, { token });
  };
  return { a, b, db, player, staff };
}

const ALL = [...PLAY_MODES];
const calm: SiteState = { message: null, closed: [], words: [] };
const openTable = (c: Contestant, more: object = {}) =>
  ask<{ ok: boolean; roomId: string; code?: string }>(c.socket, 'room:join', { settings: { turnTimeoutSec: 30 }, ...more });
const ctxOf = (rooms: RoomManager, roomId: string) => rooms.rooms.get(roomId)!;

it('lists the tables of both servers without a single card, and says when one is silent', async () => {
  const { a, b, player, staff } = await twoServers();
  const [ali, badr] = [await player(a, 'ali'), await player(b, 'badr')];
  const solo = await openTable(ali, { soloBots: true });
  const secret = await openTable(badr, { isPrivate: true });
  const moderator = await staff('moderator');
  const answer = await moderator('GET', '/games');
  expect(answer).toMatchObject({ ok: true, silent: 0 });
  const games = new Map((answer.games as LiveGame[]).map((g) => [g.id, g]));
  expect(games.get(solo.roomId)).toMatchObject({
    kind: 'bots', phase: 'playing', people: [{ id: 'ali', name: 'name-of-ali' }], computers: 3, score: [0, 0], stuck: false,
  });
  expect(games.get(secret.roomId)).toMatchObject({ kind: 'friends', private: true, phase: 'waiting', computers: 0 });
  const ctx = ctxOf(a.rooms, solo.roomId);
  const text = JSON.stringify(answer);
  expect(text).not.toMatch(/-(spades|hearts|clubs|diamonds)|"(hands|round|suit|rank|seed)"/);
  expect(text).not.toContain(ctx.shuffle.seed);
  for (const g of answer.games) {
    expect(Object.keys(g).sort()).toEqual(['computers', 'id', 'kind', 'lastMoveAt', 'people', 'phase', 'private', 'score', 'startedAt', 'stuck']);
  }

  // Nothing moved for two minutes. Without a clock, that is only a person who thinks
  ctx.progress.at -= 120_000;
  const stuck = async () => ((await moderator('GET', '/games')).games as LiveGame[]).find((g) => g.id === solo.roomId)!.stuck;
  expect(await stuck()).toBe(true);
  a.rooms.turns.clearAllTimers(ctx);
  ctx.state.settings.turnTimeoutSec = 0;
  ctx.state.round!.turnSeat = 0;
  a.rooms.broadcastMeta(ctx);
  ctx.progress.at = Date.now() - 120_000;
  expect(await stuck()).toBe(false);

  b.link.up = false;
  const start = Date.now();
  expect(await moderator('GET', '/games')).toMatchObject({ ok: true, silent: 1, games: [{ id: solo.roomId }] });
  expect(Date.now() - start).toBeLessThan(2000);
});

it('ends a ranked match on another server as void, and its players are free', async () => {
  const { a, b, player, staff } = await twoServers();
  const four: Contestant[] = [];
  for (const id of ['r1', 'r2', 'r3', 'r4']) four.push(await player(b, id));
  const seated = await playRanked(four);
  const { matchId, roomId } = seated[0].start!;
  // Asked on the server that does not run it
  const [runner, other] = b.rooms.rooms.has(roomId) ? [b, a] : [a, b];
  expect(other.rooms.rooms.has(roomId)).toBe(false);
  // Not by somebody who plays in it and may be losing
  const { answers } = await other.rooms.askServers({ what: 'end', roomId, by: four[0].id });
  expect(answers).toContainEqual({ ended: null, ownMatch: true });
  const admin = await staff('admin');
  expect(await admin('POST', `/games/${roomId}/end`, undefined, other)).toEqual({ ok: true });
  expect(ctxOf(runner.rooms, roomId).state).toMatchObject({ phase: 'match_over', winnerTeam: null });
  await vi.waitFor(() => four.forEach((c) => expect(c.results[0]).toMatchObject({ matchId, outcome: 'void' })));
  for (const c of four) {
    expect(await runner.rooms.ranked.matches.activeMatch(c.id)).toBeNull();
    expect(runner.rooms.findActiveRoomForUser(c.id)).toBeNull();
  }
  expect(await admin('POST', `/games/${roomId}/end`)).toMatchObject({ code: 'NOT_FOUND' });
  const { log } = await admin('GET', '/log');
  expect(log).toHaveLength(1);
  expect(log[0]).toMatchObject({ action: 'endGame', text: 'ranked', by: { id: 'staff-admin' } });
  expect(await ask(four[0].socket, 'queue:join', {})).toEqual({ ok: true });
}, 20_000);

it('closes a waiting table and tells its people', async () => {
  const { b, player, staff } = await twoServers();
  const host = await player(b, 'host');
  const { roomId } = await openTable(host);
  const told = new Promise((done) => host.socket.once('room:replaced', done));
  expect(await (await staff('owner'))('POST', `/games/${roomId}/end`)).toEqual({ ok: true });
  expect(await told).toEqual({ error: 'الإدارة أنهت الجلسة' });
  expect(b.rooms.rooms.has(roomId)).toBe(false);
});

it('pauses new matches with people on every server, and nothing else', async () => {
  const { a, b, db, player, staff } = await twoServers();
  const admin = await staff('admin');
  const [host, guest, waiter, ranked, late] = [
    await player(b, 'host'), await player(b, 'guest'), await player(b, 'waiter'), await player(b, 'ranked'), await player(b, 'late'),
  ];
  const { roomId } = await openTable(host);
  await ask(guest.socket, 'room:join', { roomId });
  for (const seat of [2, 3]) await ask(host.socket, 'room:set_seat', { seat, to: 'bot' });
  const running = await openTable(late, { soloBots: true });
  const ended = [waiter, ranked].map((c) => new Promise((done) => c.socket.once('queue:ended', done)));
  const notices: SiteNotice[] = [];
  host.socket.on('site:notice', (n) => notices.push(n));
  expect((await ask(waiter.socket, 'quick:join', {})).ok).toBe(true);
  expect((await ask(ranked.socket, 'queue:join', {})).ok).toBe(true);

  // Saved on a, felt on b
  expect(await admin('PUT', '/site', { ...calm, closed: ALL })).toMatchObject({ ok: true, site: { closed: ALL } });
  await vi.waitFor(() => expect(notices).toEqual([{ message: null, closed: ALL }]));
  expect(await Promise.all(ended)).toEqual([{ reason: 'paused' }, { reason: 'paused' }]);
  expect(await b.rooms.quick.size()).toBe(0);
  expect(await b.rooms.ranked.queueSize()).toBe(0);

  const paused = { ok: false, code: 'PAUSED' };
  expect(await ask(waiter.socket, 'quick:join', {})).toEqual(paused);
  expect(await ask(ranked.socket, 'queue:join', {})).toMatchObject(paused);
  expect(await openTable(waiter)).toMatchObject(paused);
  expect(await ask(host.socket, 'game:start', {})).toMatchObject(paused);
  expect(ctxOf(b.rooms, roomId).state.phase).toBe('waiting');
  // Against the computer it goes on, and what runs too
  expect((await openTable(waiter, { soloBots: true })).ok).toBe(true);
  expect(ctxOf(b.rooms, running.roomId).state.phase).not.toBe('match_over');
  // A new page hears it at once
  const page = createClient(a.url, await newMember(db, 'new'));
  cleanups.push(() => page.disconnect());
  expect(await new Promise((done) => page.once('site:notice', done))).toEqual({ message: null, closed: ALL });

  await admin('PUT', '/site', calm);
  await vi.waitFor(() => expect(b.rooms.isPaused('friends')).toBe(false));
  expect((await ask(host.socket, 'game:start', {})).ok).toBe(true);
  expect((await admin('GET', '/log')).log.map((l: any) => [l.action, l.until])).toEqual([...ALL.map(() => ['pause', 0]), ...ALL.map(() => ['pause', FOREVER])]);
}, 20_000);

it('pauses one way to play and leaves the others, and ends a message by itself', async () => {
  const { a, b, player, staff } = await twoServers();
  const admin = await staff('admin');
  const someone = await player(b, 'someone');
  const message = { ar: 'بعد شوي', en: 'Soon', until: Date.now() + 700 };
  await admin('PUT', '/site', { ...calm, message, closed: ['ranked'] });
  await vi.waitFor(() => expect(b.rooms.site.notice).toEqual({ message, closed: ['ranked'] }));
  expect(await ask(someone.socket, 'queue:join', {})).toMatchObject({ code: 'PAUSED' });
  expect((await openTable(someone)).ok).toBe(true);
  const told: SiteNotice[] = [];
  someone.socket.on('site:notice', (n) => told.push(n));
  await new Promise((done) => setTimeout(done, 750));
  await b.rooms.site.load(); // the timer does this
  await vi.waitFor(() => expect(told).toEqual([{ message: null, closed: ['ranked'] }]));
  expect(a.rooms.site.notice.message).toBeNull();
});

it('shows who is online, takes a player out of a game, and writes to players and games', async () => {
  const { a, b, player, staff } = await twoServers();
  const admin = await staff('admin');
  const [host, bad] = [await player(b, 'host'), await player(b, 'bad')];
  const { roomId } = await openTable(host);
  await ask(bad.socket, 'room:join', { roomId });
  const { answers } = await a.rooms.askServers<OnlineAnswer>({ what: 'online' });
  expect(answers.flat().sort((x, y) => x.id.localeCompare(y.id))).toEqual([{ id: 'bad', playing: 'friends' }, { id: 'host', playing: 'friends' }]);

  expect(await admin('POST', `/games/${roomId}/say`, { text: 'لحظة' })).toEqual({ ok: true });
  await vi.waitFor(() => expect(host.meta?.chat.at(-1)?.text).toBe('الإدارة: لحظة'));

  const told = new Promise((done) => bad.socket.once('room:replaced', done));
  expect(await admin('POST', '/players/bad', { action: 'kick' })).toMatchObject({ ok: true, player: { online: true } });
  expect(await told).toEqual({ error: 'الإدارة طلعتك من الجلسة' });
  expect(ctxOf(b.rooms, roomId).state.players[1].open).toBe(true);
  expect((await ask<{ ok: boolean }>(bad.socket, 'room:join', { roomId })).ok).toBe(false);
  expect(await admin('POST', '/players/bad', { action: 'kick' })).toMatchObject({ code: 'NOT_FOUND' });

  const news = new Promise((done) => bad.socket.once('staff:told', done));
  await admin('POST', '/players/bad', { action: 'tell', text: 'انتبه لكلامك' });
  await news;
});

it('keeps the message and the words, checks them, and stays with the last ones when the database is away', async () => {
  const { a, b, db, player, staff } = await twoServers();
  const admin = await staff('admin');
  const site: SiteState = { message: { ar: 'تحديث الليلة', en: 'Update tonight' }, closed: [], words: ['خروف', 'Banana'] };
  expect(await admin('PUT', '/site', site)).toEqual({ ok: true, site });
  await vi.waitFor(() => expect(b.rooms.site.notice.message).toEqual(site.message));
  expect((await admin('GET', '/log')).log.map((l: any) => l.action).sort()).toEqual(['message', 'words']);
  expect(await admin('PUT', '/site', site)).toEqual({ ok: true, site });
  expect((await admin('GET', '/log')).log).toHaveLength(2);

  expect(withoutBadWords('يا خـــروف، ba4naaana BANANAAAA b@n@na')).toBe('يا ***، ba4naaana *** ***');
  expect(withoutBadWords('الخروف خروفين bananas')).toBe('*** خروفين bananas');
  expect(isFineName('Banana 7')).toBe(false);
  expect(isFineName('Bananas')).toBe(true);
  const talker = await player(b, 'talker');
  await openTable(talker);
  await ask(talker.socket, 'chat:send', 'انت خَرُوف');
  await vi.waitFor(() => expect(talker.meta?.chat.at(-1)?.text).toBe('انت ***'));

  const bad = [
    { ...site, words: ['a'] }, { ...site, words: ['two words'] }, { ...site, words: ['x'.repeat(41)] }, { ...site, words: [5] },
    { ...site, words: Array.from({ length: 201 }, (_, i) => `word${i}`) }, { ...site, closed: ['all'] }, { ...site, closed: true }, { ...site, message: { ar: 'x', en: ' ' } }, {},
  ];
  for (const body of bad) expect(await admin('PUT', '/site', body), JSON.stringify(body).slice(0, 80)).toMatchObject({ code: 'INVALID' });
  expect(isOneWord('ـَ')).toBe(false);
  // The longest list still gets through
  const words = Array.from({ length: 200 }, (_, i) => `${'ك'.repeat(20)}${'ب'.repeat(16)}${1000 + i}`);
  expect((await admin('PUT', '/site', { ...site, message: { ar: 'م'.repeat(300), en: 'x' }, words })).site).toMatchObject({ message: { ar: 'م'.repeat(200) }, words });

  vi.spyOn(console, 'error').mockImplementation(() => {});
  cleanups.push(() => vi.restoreAllMocks());
  vi.spyOn(db, 'get').mockRejectedValue(new Error('away'));
  await a.rooms.site.load();
  expect(a.rooms.site.notice.message?.en).toBe('x');
});

it('shows how the servers are', async () => {
  const { a, b, player, staff } = await twoServers();
  const c = await player(b, 'someone');
  await openTable(c);
  const tester = await staff('tester');
  const health = (await tester('GET', '/health')) as AdminHealth;
  expect(health).toMatchObject({ silent: 0, queues: { ranked: 0, quick: 0 }, waitingProblems: 0 });
  expect(health.servers).toHaveLength(2);
  expect(health.servers.map((s) => [s.release, s.people, s.tables]).sort()).toEqual([['dev', 0, 0], ['dev', 1, 1]]);
  expect(health.databaseMs).toBeGreaterThanOrEqual(0);
  expect(health.sharedMs).toBeGreaterThanOrEqual(0);

  vi.spyOn(a.rooms.quick, 'size').mockReturnValue(new Promise(() => {}));
  expect(await tester('GET', '/health')).toMatchObject({ ok: true, sharedMs: null });
});

it('lets every role do only what it may, and has no test tools on the real site', async () => {
  const { a, b, player, staff } = await twoServers();
  const { roomId } = await openTable(await player(b, 'host'));
  const refused = { ok: false, code: 'NOT_ALLOWED' };
  const moderator = await staff('moderator');
  expect(await moderator('POST', `/games/${roomId}/end`)).toMatchObject(refused);
  expect(await moderator('PUT', '/site', { ...calm, closed: ALL })).toMatchObject(refused);
  expect(await moderator('GET', '/site')).toMatchObject(refused);
  expect(await moderator('GET', '/health')).toMatchObject(refused);
  const tester = await staff('tester');
  expect(await tester('GET', '/games')).toMatchObject(refused);
  expect(await tester('POST', `/games/${roomId}/end`)).toMatchObject(refused);
  expect(a.rooms.isPaused('quick')).toBe(false);
  expect(b.rooms.rooms.has(roomId)).toBe(true);

  const owner = await staff('owner');
  const res = await owner('POST', '/tools', { tool: 'autoRound' }).catch(() => 'no answer in JSON');
  expect(res).toBe('no answer in JSON');
});

it('has test tools on the dev site, for the own friendly table on any server', async () => {
  config.developersOnly = true;
  const { a, b, staff } = await twoServers();
  const tester = await staff('tester');
  const use = (tool: object) => tester('POST', '/tools', tool, a);
  const c = await connectAs(b.url, tester.token, 'staff-tester');
  cleanups.push(() => c.socket.disconnect());
  expect(await use({ tool: 'autoRound' })).toMatchObject({ code: 'NOT_FOUND' });
  const { roomId } = await openTable(c, { soloBots: true });
  const ctx = ctxOf(b.rooms, roomId);

  expect(await use({ tool: 'score', ours: 100, theirs: 40 })).toEqual({ ok: true });
  await vi.waitFor(() => expect(c.view).toMatchObject({ scoreUs: 100, scoreThem: 40 }));
  for (const wrong of [{ tool: 'score', ours: 152, theirs: 0 }, { tool: 'score', ours: -1, theirs: 0 }, { tool: 'finish' }, { tool: 'hand' }]) {
    expect(await use(wrong)).toMatchObject({ code: 'INVALID' });
  }
  expect(await use({ tool: 'autoRound' })).toEqual({ ok: true });
  expect(ctx.autoPlaySeats.has(0)).toBe(true);
  ctx.state.phase = 'round_over';
  b.rooms.turns.nextRound(ctx);
  expect(ctx.autoPlaySeats.has(0)).toBe(false);

  ctx.contest = { kind: 'ranked', matchId: 'x' };
  expect(await use({ tool: 'finish', won: true })).toMatchObject({ code: 'NOT_ALLOWED' });
  ctx.contest = null;
  expect(await (await staff('moderator'))('POST', '/tools', { tool: 'finish', won: true })).toMatchObject({ code: 'NOT_ALLOWED' });
  expect(await use({ tool: 'finish', won: false })).toEqual({ ok: true });
  expect(ctx.state).toMatchObject({ phase: 'match_over', winnerTeam: 'them', scoreUs: 100, scoreThem: 152 });
  expect((await tester('GET', '/log')).log.map((l: any) => [l.action, l.text])).toEqual([
    ['tool', 'finish lost'], ['tool', 'autoRound'], ['tool', 'score 100-40'],
  ]);
});
