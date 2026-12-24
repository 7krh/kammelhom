import type { AddressInfo } from 'node:net';
import { FOREVER, PLAY_MODES, statesOf, type AdminHealth, type LiveGame, type SiteNotice, type SiteState, type StaffRole } from '@kammelhom/engine';
import { afterEach, expect, it, vi } from 'vitest';
import { ErrorLog } from '../src/admin/errorLog.js';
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
import { dayName } from '../src/store/stats.js';
import { ask, createClient } from './helpers.js';
import { connectAs, finishNow, newMember, playRanked, type Contestant } from './rankedHelpers.js';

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
const usual: Pick<SiteState, 'play' | 'plans'> = { play: { rankedHours: null, turnSec: 15, fillSec: 15 }, plans: [] };
const calm: SiteState = { message: null, closed: [], words: [], ...usual };
const openTable = (c: Contestant, more: object = {}) =>
  ask<{ ok: boolean; roomId: string; code?: string }>(c.socket, 'room:join', { settings: { turnTimeoutSec: 30 }, ...more });
const ctxOf = (rooms: RoomManager, roomId: string) => rooms.rooms.get(roomId)!;

it('lists the tables of both servers without a single card, and says when one is silent', async () => {
  const { a, b, player, staff } = await twoServers();
  const [ali, badr] = [await player(a, 'ali'), await player(b, 'badr')];
  const solo = await openTable(ali, { soloBots: true });
  const secret = await openTable(badr, { isPrivate: true });
  const moderator = await staff('moderator');
  // The code of a private table would let a moderator in
  expect((await moderator('GET', '/games')).games.map((g: LiveGame) => g.id)).toEqual(['', '']);
  const admin = await staff('admin');
  const answer = await admin('GET', '/games');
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
    const keys = ['computers', 'id', 'kind', 'lastMoveAt', 'people', 'phase', 'private', 'record', 'score', 'startedAt', 'stuck'];
    expect(Object.keys(g).sort()).toEqual(keys.filter((k) => k !== 'record' || g.phase !== 'waiting'));
  }

  // Nothing moved for two minutes. Without a clock, that is only a person who thinks
  ctx.progress.at -= 120_000;
  const stuck = async () => ((await admin('GET', '/games')).games as LiveGame[]).find((g) => g.id === solo.roomId)!.stuck;
  expect(await stuck()).toBe(true);
  a.rooms.turns.clearAllTimers(ctx);
  ctx.state.settings.turnTimeoutSec = 0;
  ctx.state.round!.turnSeat = 0;
  a.rooms.broadcastMeta(ctx);
  ctx.progress.at = Date.now() - 120_000;
  expect(await stuck()).toBe(false);

  b.link.up = false;
  const start = Date.now();
  expect(await admin('GET', '/games')).toMatchObject({ ok: true, silent: 1, games: [{ id: solo.roomId }] });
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
  expect(answers.flatMap((x) => x.here).sort()).toEqual(['bad', 'host']);
  expect(answers.flatMap((x) => x.playing)).toEqual(['host', 'bad'].map((id) => ({ id, kind: 'friends', room: roomId })));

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

it('lets staff watch any table unseen, without a hidden card', async () => {
  const { a, b, player, staff } = await twoServers();
  const [admin, moderator, tester] = [await staff('admin'), await staff('moderator'), await staff('tester')];
  const [host, guest] = [await player(b, 'host'), await player(b, 'guest')];
  const { roomId } = await openTable(host, { isPrivate: true, password: 'open-sesame' });
  await ask(guest.socket, 'room:join', { roomId, password: 'open-sesame' });
  for (const seat of [2, 3]) await ask(host.socket, 'room:set_seat', { seat, to: 'bot' });
  expect(await ask(host.socket, 'game:start', {})).toMatchObject({ ok: true });
  const ctx = ctxOf(b.rooms, roomId);
  const chat = ctx.chat.length;

  const seen = await admin('GET', `/games/${roomId}/watch`, undefined, a);
  expect(seen).toMatchObject({ ok: true, match: { roomId }, meta: { isSpectator: true, spectators: [] }, game: { id: roomId, kind: 'friends' } });
  const text = JSON.stringify(seen);
  for (const secret of [ctx.shuffle.seed, 'open-sesame', 'deckRemaining', 'initialHands', 'availableProjects']) expect(text).not.toContain(secret);
  const open = JSON.stringify([seen.match.round.floorCard, seen.match.round.currentTrick, seen.match.round.completedTricks]);
  for (const card of Object.values(ctx.state.round!.hands).flat()) if (!open.includes(card.id)) expect(text).not.toContain(`"${card.id}"`);
  for (let i = 0; i < 3; i++) await admin('GET', `/games/${roomId}/watch`);
  expect([ctx.chat.length, ctx.spectators.size]).toEqual([chat, 0]);
  const { log } = await admin('GET', '/log');
  expect(log.map((l: any) => l.action)).toEqual(['watch']);
  expect(log[0].game).toBeTruthy();

  const refused = { ok: false, code: 'NOT_ALLOWED' };
  expect(await moderator('GET', `/games/${roomId}/watch`)).toMatchObject(refused);
  expect(await tester('GET', `/games/${roomId}/watch`)).toMatchObject(refused);
  expect(await admin('GET', '/games/NOPE/watch')).toMatchObject({ code: 'NOT_FOUND' });

  b.link.up = false;
  expect(await admin('GET', `/games/${roomId}/watch`)).toMatchObject({ code: 'UNAVAILABLE' });
}, 20_000);

it('keeps staff out of a ranked match they play in, and saves it for the search', async () => {
  const { a, b, db, player, staff } = await twoServers();
  const four: Contestant[] = [];
  for (const id of ['staff-admin', 'r2', 'r3', 'r4']) four.push(await player(b, id));
  const seated = await playRanked(four);
  const admin = await staff('admin');
  const owner = await staff('owner');
  const refused = { ok: false, code: 'NOT_ALLOWED' };
  for (const id of ['r2', 'r3']) {
    expect(await admin('POST', `/players/${id}`, { action: 'kick' })).toMatchObject(refused);
    expect(await admin('POST', `/players/${id}`, { action: 'signOut' })).toMatchObject(refused);
  }
  const { roomId, matchId } = seated[0].start!;
  // Watching shows less than their own seat
  expect(await admin('GET', `/games/${roomId}/watch`)).toMatchObject({ ok: true, match: { round: { myHand: [] } } });
  const rooms = a.rooms.rooms.has(roomId) ? a.rooms : b.rooms;
  finishNow(rooms, ctxOf(rooms, roomId), 160, 90);
  await rooms.ranked.matches.report(matchId, 'r2', 'r3', 'abuse', ['x']);

  let game: any;
  await vi.waitFor(async () => {
    [game] = (await owner('GET', '/past-games')).games;
    expect(game).toMatchObject({ kind: 'ranked', winner: 'us', score: [160, 90], computers: 0 });
  });
  expect(game.people.map((p: any) => p.id).sort()).toEqual(['r2', 'r3', 'r4', 'staff-admin']);
  await vi.waitFor(async () => {
    const detail = (await owner('GET', `/past-games/${game.id}`)).game;
    expect(Object.keys(detail.points)).toHaveLength(4);
    expect(detail.reports).toMatchObject([{ about: { id: 'r3' }, reason: 'abuse' }]);
  });
  const found = async (query: string) => (await owner('GET', `/past-games?${query}`)).games.length;
  expect(await Promise.all(['player=r2', 'player=r2&with=r3', 'player=r2&with=nobody', 'player=nobody', 'kind=quick', 'day=2020-01-01'].map(found))).toEqual([1, 1, 0, 0, 0, 0]);
  expect(await found(`day=${dayName(game.startedAt)}&kind=ranked`)).toBe(1);
  expect(await owner('GET', '/past-games?day=yesterday')).toMatchObject({ code: 'INVALID' });
  expect(await (await staff('moderator'))('GET', '/past-games')).toMatchObject(refused);

  // Only the owner takes a match back, and only once
  expect((await owner('GET', `/past-games/${game.id}`)).game.canUndo).toBe(true);
  expect((await admin('GET', `/past-games/${game.id}`)).game.canUndo).toBe(false);
  expect(await admin('POST', `/past-games/${game.id}/undo`)).toMatchObject(refused);
  expect(await owner('POST', `/past-games/${game.id}/undo`)).toEqual({ ok: true });
  expect(await owner('POST', `/past-games/${game.id}/undo`)).toMatchObject({ code: 'ALREADY_DONE' });
  expect((await owner('GET', `/past-games/${game.id}`)).game).toMatchObject({ undone: true, canUndo: false });
  expect(await owner('GET', '/players/r2/more')).toMatchObject({ ok: true, rank: null, leagues: [] });
  const { friends } = await owner('GET', '/players/r2/more');
  expect(friends).toHaveLength(3);
  expect(friends.map((f: any) => f.together + f.against)).toEqual([1, 1, 1]);

  // A deleted player leaves an id without a name, and can take their own games along before
  const accounts = new Accounts(db, new Leagues(db));
  expect((await accounts.export('r4')).filter((i) => i.sk === 'GAME')).toMatchObject([{ kind: 'ranked' }]);
  expect(JSON.stringify((await accounts.export('r4')).filter((i) => i.sk === 'GAME'))).not.toContain('r2');
  await accounts.requestDeletion('r4');
  await accounts.removeDue(Date.now() + 8 * 86_400_000);
  expect(await found('player=r4')).toBe(0);
  expect(await found('player=r2')).toBe(1);
}, 25_000);

it('saves a friendly game that everybody left, once, and none against computers alone', async () => {
  const { b, player, staff } = await twoServers();
  const owner = await staff('owner');
  const [host, guest, solo] = [await player(b, 'host'), await player(b, 'guest'), await player(b, 'solo')];
  const { roomId } = await openTable(host);
  await ask(guest.socket, 'room:join', { roomId });
  for (const seat of [2, 3]) await ask(host.socket, 'room:set_seat', { seat, to: 'bot' });
  await ask(host.socket, 'game:start', {});
  await openTable(solo, { soloBots: true });
  for (const c of [guest, host, solo]) await ask(c.socket, 'room:leave', {});
  await vi.waitFor(async () => expect((await owner('GET', '/past-games')).games).toMatchObject([{ kind: 'friends', winner: null, people: [{ left: true }, { left: true }] }]));

  // They may look at it card by card, and nobody else
  const mine = async (session: string, path = '') =>
    (await (await fetch(`${b.url}/api/me/games${path}`, { headers: { Cookie: `session=${session}` } })).json()) as any;
  const [game] = (await mine(host.session)).games;
  expect(game).toMatchObject({ kind: 'friends', seat: 0, people: [{ name: 'name-of-guest' }, { name: 'name-of-host' }] });
  expect(JSON.stringify(game)).not.toMatch(/"(host|guest)"/);
  const { replay } = await mine(guest.session, `/${game.id}`);
  expect(replay).toMatchObject([{ n: 1, tricks: [], hands: [expect.stringMatching(/^(..){5}$/), expect.any(String), expect.any(String), expect.any(String)] }]);
  expect(await mine(solo.session)).toEqual({ ok: true, games: [] });
  expect(await mine(solo.session, `/${game.id}`)).toMatchObject({ code: 'NOT_FOUND' });
  const seen = await owner('GET', `/past-games/${game.id}/replay`);
  expect(seen).toMatchObject({ ok: true, replay });
  expect(seen.cast).toEqual([{ name: 'name-of-host' }, { name: 'name-of-guest' }]);
  const states = statesOf(seen.film[0]);
  expect(states[0].state).toMatchObject({ phase: 'bidding_r1', players: { 0: { id: 'p0', name: '' }, 1: { id: 'p1' }, 2: { id: 'c2', isBot: true } } });
  expect(JSON.stringify(seen)).not.toMatch(/"(host|guest)"/);
  expect(await (await staff('moderator'))('GET', `/past-games/${game.id}/replay`)).toMatchObject({ code: 'NOT_ALLOWED' });

  // Only the owner sees who shares a network
  expect(await owner('GET', '/players/host/networks')).toMatchObject({ networks: [{ others: expect.arrayContaining([expect.objectContaining({ id: 'guest' })]) }] });
  const admin = await staff('admin');
  expect(await admin('GET', '/players/host/networks')).toMatchObject({ code: 'NOT_ALLOWED' });
  expect(await admin('GET', '/odd-pairs')).toEqual({ ok: true, pairs: [] });
}, 15_000);

it('keeps the message and the words, checks them, and stays with the last ones when the database is away', async () => {
  const { a, b, db, player, staff } = await twoServers();
  const admin = await staff('admin');
  const site: SiteState = { message: { ar: 'تحديث الليلة', en: 'Update tonight' }, closed: [], words: ['خروف', 'Banana'], ...usual };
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

it('lets only the owner change how games play, for every server and new tables', async () => {
  const { a, b, player, staff } = await twoServers();
  const [owner, admin] = [await staff('owner'), await staff('admin')];
  const hour = new Date(Date.now() + 3 * 3_600_000).getUTCHours();
  const closed = { from: (hour + 2) % 24, to: (hour + 3) % 24 };
  const play: SiteState['play'] = { rankedHours: closed, turnSec: 30, fillSec: 5 };
  expect(await admin('PUT', '/site', { ...calm, play })).toMatchObject({ code: 'NOT_ALLOWED' });
  // An older page leaves it out
  expect(await admin('PUT', '/site', { message: null, closed: [], words: ['abcd'] })).toMatchObject({ ok: true, site: { play: usual.play } });
  for (const wrong of [{ ...play, turnSec: 12 }, { ...play, fillSec: 0 }, { ...play, rankedHours: { from: 5, to: 5 } }, { ...play, rankedHours: { from: 5.5, to: 9 } }, {}]) {
    expect(await owner('PUT', '/site', { ...calm, play: wrong })).toMatchObject({ code: 'INVALID' });
  }
  expect(await owner('PUT', '/site', { ...calm, play })).toMatchObject({ ok: true, site: { play } });
  await vi.waitFor(() => expect(b.rooms.play).toEqual(play));
  const p = await player(b, 'early');
  const refusedAt = (await ask<{ code: string; retryAt: number }>(p.socket, 'queue:join', {}));
  expect(refusedAt).toMatchObject({ code: 'RANKED_CLOSED' });
  expect(new Date(refusedAt.retryAt + 3 * 3_600_000).getUTCHours()).toBe(closed.from);

  expect(await ask(p.socket, 'quick:join', {})).toMatchObject({ ok: true });
  // Alone, so computers come after at most five seconds
  await vi.waitFor(() => expect([...a.rooms.rooms.values(), ...b.rooms.rooms.values()]).toHaveLength(1), { timeout: 8000 });
  const [table] = [...a.rooms.rooms.values(), ...b.rooms.rooms.values()];
  expect(table.state.settings.turnTimeoutSec).toBe(30);
  await vi.waitFor(async () => {
    const [today] = (await owner('GET', '/overview?days=1')).days;
    expect(today.waits.quick[1]).toBe(1);
    expect(today.waits.quick[0]).toBeLessThanOrEqual(7);
  });
}, 20_000);

it('starts and ends what was planned by itself', async () => {
  const { a, b, staff } = await twoServers();
  const admin = await staff('admin');
  const now = Date.now();
  const update = { id: 'update-tonight', from: now + 3_600_000, until: now + 7_200_000, message: { ar: 'تحديث', en: 'Update' }, closed: ['ranked'] as const };
  for (const wrong of [{ ...update, until: now }, { ...update, message: null, closed: [] }, { ...update, message: { ar: 'x', en: '' } }, { ...update, closed: ['all'] }, null]) {
    expect(await admin('PUT', '/site', { ...calm, plans: [wrong] })).toMatchObject({ code: 'INVALID' });
  }
  expect(await admin('PUT', '/site', { ...calm, plans: [update] })).toMatchObject({ ok: true, site: { plans: [update] } });
  await vi.waitFor(async () => expect((await b.rooms.site.read()).plans).toHaveLength(1));
  expect(b.rooms.isPaused('ranked')).toBe(false);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(update.from + 1000);
  cleanups.push(() => clock.mockRestore());
  for (const s of [a, b]) {
    expect(s.rooms.isPaused('ranked')).toBe(true);
    expect(s.rooms.isPaused('quick')).toBe(false);
    expect(s.rooms.site.notice).toEqual({ message: { ar: 'تحديث', en: 'Update', until: update.until }, closed: ['ranked'] });
  }
  clock.mockReturnValue(update.until + 1000);
  expect(a.rooms.site.notice).toEqual({ message: null, closed: [] });
  clock.mockRestore();
  expect((await admin('PUT', '/site', calm)).site.plans).toEqual([]);
  expect((await admin('GET', '/log')).log.map((l: any) => [l.action, l.until])).toEqual([['plan', 0], ['plan', update.until]]);
});

it('collects what went wrong without private details, and what players sent', async () => {
  const { a, db, staff } = await twoServers();
  const tester = await staff('tester');
  const errors = new ErrorLog(db);
  for (const n of [1, 2]) errors.add(`[ranked] match ${n} failed for saad@mail.test`);
  await errors.save();
  errors.add('[ranked] match 3 failed for saad@mail.test');
  await errors.save();
  const [error, ...others] = (await tester('GET', '/errors')).errors;
  expect(others).toEqual([]);
  expect(error).toMatchObject({ count: 3, text: expect.stringContaining('[email]') });
  expect(await tester('POST', `/errors/${error.id}/done`)).toEqual({ ok: true });
  expect((await tester('GET', '/errors')).errors).toEqual([]);
  expect(await (await staff('moderator'))('GET', '/problems')).toMatchObject({ code: 'NOT_ALLOWED' });
  await fetch(`${a.url}/api/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: a.url },
    body: JSON.stringify({ kind: 'bug', text: 'The cards are stuck', details: {} }),
  });
  expect((await tester('GET', '/problems')).problems).toMatchObject([{ kind: 'bug', text: 'The cards are stuck' }]);
});

it('posts on Discord for the owner only, and says when it cannot', async () => {
  const before = { token: config.discordBotToken, channel: config.discordUpdatesChannel };
  cleanups.push(() => Object.assign(config, { discordBotToken: before.token, discordUpdatesChannel: before.channel }));
  Object.assign(config, { discordBotToken: 'token', discordUpdatesChannel: '77' });
  const { staff } = await twoServers();
  const real = globalThis.fetch;
  const sent: { url: string; body: any }[] = [];
  let status = 200;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith('https://discord.com')) return real(url, init);
    sent.push({ url, body: JSON.parse(String(init?.body)) });
    return Response.json({}, { status });
  });
  cleanups.push(() => vi.unstubAllGlobals());
  const post = { ar: { title: 'بطولة', points: ['يوم الخميس'] }, en: { title: 'Cup', points: ['On Thursday @everyone'] } };
  expect(await (await staff('admin'))('POST', '/discord', post)).toMatchObject({ code: 'NOT_ALLOWED' });
  const owner = await staff('owner');
  for (const wrong of [{}, { ar: post.ar }, { ...post, en: { title: 'x', points: [] } }]) expect(await owner('POST', '/discord', wrong)).toMatchObject({ code: 'INVALID' });
  expect(await owner('POST', '/discord', post)).toEqual({ ok: true });
  expect(sent).toMatchObject([{ url: 'https://discord.com/api/v10/channels/77/messages', body: { allowed_mentions: { parse: [] } } }]);
  expect((await owner('GET', '/log')).log).toMatchObject([{ action: 'discord', text: 'بطولة' }]);
  status = 403;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await owner('POST', '/discord', post)).toMatchObject({ code: 'UNAVAILABLE' });
  expect((await owner('GET', '/log')).log).toHaveLength(1);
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
