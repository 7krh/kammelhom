import type { AddressInfo } from 'node:net';
import type { ClientMatchView } from '@kammelhom/engine';
import type { Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { networkOf } from '../src/net/address.js';
import { createKammelhomServer, type KammelhomServerInstance } from '../src/app.js';
import { ask, createClient, newSession, sleep } from './helpers.js';

describe('a hostile client', () => {
  let server: KammelhomServerInstance;
  let url: string;
  const open: Socket[] = [];

  /** A client that remembers everything the server ever sent it. */
  const connect = (session?: string) => {
    const socket = createClient(url, session);
    const received: string[] = [];
    let view: ClientMatchView | undefined;
    socket.onAny((event, data) => {
      received.push(JSON.stringify(data));
      if (event === 'game:state') view = data as ClientMatchView;
    });
    open.push(socket);
    return { socket, received, view: () => view };
  };

  beforeAll(async () => {
    server = createKammelhomServer();
    await new Promise<void>((r) => server.httpServer.listen(0, '127.0.0.1', () => r()));
    url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  });
  afterEach(() => open.splice(0).forEach((s) => s.disconnect()));
  afterAll(() => server.close());

  it('cannot look like many people with one IPv6 network', () => {
    expect(networkOf('2001:db8:1:2::1')).toBe(networkOf('2001:0db8:1:2:ffff:1:2:3'));
    expect(networkOf('2001:db8:1:2::1')).not.toBe(networkOf('2001:db8:1:3::1'));
    expect(networkOf('::1')).toBe('0:0:0:0::/64');
    expect(networkOf('::ffff:10.0.0.7')).toBe('10.0.0.7');
    expect(networkOf('10.0.0.7')).toBe('10.0.0.7');
  });

  it('cannot connect without a session signed by the server', async () => {
    const { socket } = connect('made.up');
    const error = await new Promise<Error>((r) => socket.once('connect_error', r));
    expect(error.message).toBe('unauthorized');
  });

  it("cannot take another player's seat or read their hand", async () => {
    const session = await newSession(url);
    const headers = { Authorization: `Bearer ${session}` };
    const { id: victimId } = (await (await fetch(`${url}/api/me`, { headers })).json()) as { id: string };
    const victim = connect(session);
    const { roomId } = await ask<{ roomId: string }>(victim.socket, 'room:join', {
      playerName: 'صاحب المقعد', password: 'x1', soloBots: true, settings: { turnTimeoutSec: 0 },
    });
    await sleep(60);

    const thief = connect();
    // Knowing the id is not enough: neither the password nor the seat is skipped
    const claim = { roomId, playerName: 'لص', playerId: victimId, userId: victimId };
    expect((await ask(thief.socket, 'room:join', claim)).ok).toBe(false);
    const joined = await ask<{ seat: number }>(thief.socket, 'room:join', { ...claim, password: 'x1' });
    expect(joined.seat).not.toBe(0);
    await sleep(60);

    expect(thief.received.join()).not.toContain(victimId);
    const stolen = thief.view()!.round!.myHand.map((c) => c.id);
    for (const card of victim.view()!.round!.myHand) expect(stolen).not.toContain(card.id);

    // The real player gets the same seat back after a reconnect, without the password
    victim.socket.disconnect();
    await sleep(60);
    const back = connect(session);
    expect(await ask(back.socket, 'room:join', { roomId, playerName: 'أنا' })).toMatchObject({ ok: true, seat: 0 });
  });

  it('cannot crash the server with malformed messages', async () => {
    const junk = [undefined, null, 7, NaN, '', 'x'.repeat(9000), [], [[]], {}, { action: {} }, { cardId: [] },
      { __proto__: null, offenderSeat: 9 }, { offenderSeat: 1, trickIndex: 1e9 }, { settings: 5, roomId: {} }, -1, 99];
    const events = ['account:sync', 'account:update_prefs', 'room:update_settings', 'room:switch_seat', 'room:set_seat', 'quick:join', 'game:cut',
      'game:bid', 'game:double', 'game:declare_projects', 'game:play_card', 'game:qayd_submit', 'game:qayd_quick',
      'chat:send', 'emote:send'];
    await Promise.all(events.map(async (event) => {
      const { socket } = connect();
      await ask(socket, 'room:join', { playerName: 'x' });
      for (const payload of junk) socket.emit(event, payload);
      for (const payload of junk.slice(0, 6)) socket.emit(event, payload, 'not a function');
      await sleep(150);
    }));
    expect((await fetch(`${url}/api/health`)).status).toBe(200);
    expect((await ask(connect().socket, 'room:join', { playerName: 'x', settings: { targetScore: 'NaN' } })).ok).toBe(true);
  });

  it('is slowed down, then disconnected, when it floods', async () => {
    const { socket } = connect();
    await ask(socket, 'room:join', { playerName: 'x' });
    const replies = await Promise.all(Array.from({ length: 12 }, () => ask(socket, 'chat:send', 'سبام')));
    expect(replies.filter((r) => r.ok).length).toBeLessThan(9);
    const gone = new Promise((r) => socket.once('disconnect', r));
    for (let i = 0; i < 400; i++) socket.emit('rooms:list');
    expect(await gone).toBe('io server disconnect');
  });

  it('cannot fake a game call, act as a spectator, or restart a running match', async () => {
    const host = connect();
    const { roomId } = await ask<{ roomId: string }>(host.socket, 'room:join', {
      playerName: 'x', soloBots: true, settings: { turnTimeoutSec: 0 },
    });
    expect((await ask(host.socket, 'emote:send', 'صن')).ok).toBe(false);

    const spectator = connect();
    await ask(spectator.socket, 'room:join', { roomId, playerName: 'y', spectate: true });
    await sleep(60);
    expect(spectator.view()!.round!.myHand).toEqual([]);
    for (const event of ['game:qayd_dismiss', 'game:qayd_open', 'game:start', 'game:take_trick']) {
      expect((await ask(spectator.socket, event)).ok).toBe(false);
    }
    const deal = host.view()!.round!.dealNumber;
    host.socket.emit('game:start');
    await sleep(60);
    expect(host.view()!.round!.dealNumber).toBe(deal);
  });

  it('sees one hand only, with several tabs or after leaving and coming back', async () => {
    const session = await newSession(url);
    const [tab1, tab2] = [connect(session), connect(session)];
    const settings = { turnTimeoutSec: 0 };
    const { roomId } = await ask<{ roomId: string }>(tab1.socket, 'room:join', { playerName: 'a', soloBots: true, settings });
    const friend = connect();
    await ask(friend.socket, 'room:join', { roomId, playerName: 'b' });

    // The second tab takes over, the first one is out
    expect(await ask(tab2.socket, 'room:join', { roomId, playerName: 'a' })).toMatchObject({ seat: 0 });
    expect((await ask(tab1.socket, 'game:toggle_auto_play')).ok).toBe(false);
    await ask(tab2.socket, 'room:leave');
    await sleep(60);
    const before = tab1.received.length;

    // A stranger gets the free seat; the player who left can only watch now
    const stranger = connect();
    expect(await ask(stranger.socket, 'room:join', { roomId, playerName: 'c' })).toMatchObject({ seat: 0 });
    expect(await ask(tab2.socket, 'room:join', { roomId, playerName: 'a' })).toMatchObject({ spectator: true });
    await sleep(60);
    expect(tab1.received.slice(before).join()).not.toContain('myHand');
    expect(tab2.view()!.round!.myHand).toEqual([]);
  });

  it('cannot guess a room password by trying them all', async () => {
    const host = connect();
    const { roomId } = await ask<{ roomId: string }>(host.socket, 'room:join', { playerName: 'x', password: '0007' });
    const session = await newSession(url);
    for (let i = 0; i < 6; i++) {
      const { socket } = connect(session); // reconnecting does not give new tries
      expect((await ask(socket, 'room:join', { roomId, playerName: 'y', password: `000${i}` })).ok).toBe(false);
      socket.disconnect();
    }
    const right = await ask(connect(session).socket, 'room:join', { roomId, playerName: 'y', password: '0007' });
    expect(right.error).toContain('محاولات كثيرة');
  });

  it('cannot open tables by watching, or lose its own table on a wrong password', async () => {
    const watcher = connect();
    expect((await ask(watcher.socket, 'room:join', { roomId: 'NOPE', spectate: true })).ok).toBe(false);
    const locked = await ask<{ roomId: string }>(connect().socket, 'room:join', { playerName: 'x', password: 'p' });
    const mine = await ask<{ roomId: string }>(watcher.socket, 'room:join', { playerName: 'y', soloBots: true });
    expect((await ask(watcher.socket, 'room:join', { roomId: locked.roomId, password: 'no' })).ok).toBe(false);
    expect(await ask(watcher.socket, 'account:sync', { displayName: 'y' })).toMatchObject({ activeRoomId: mine.roomId });
    expect((await ask(watcher.socket, 'game:toggle_auto_play').catch(() => ({ ok: true }))).ok).toBe(true);
  });

  it("does not close a table while a friend's connection is down", async () => {
    const session = await newSession(url);
    const [a, b] = [connect(), connect(session)];
    const { roomId } = await ask<{ roomId: string }>(a.socket, 'room:join', { playerName: 'a', soloBots: true });
    const { seat } = await ask<{ seat: number }>(b.socket, 'room:join', { roomId, playerName: 'b' });
    b.socket.disconnect();
    await sleep(60);
    await ask(a.socket, 'room:leave');
    expect(await ask(connect(session).socket, 'room:join', { roomId, playerName: 'b' })).toMatchObject({ roomId, seat });
  });

  it('gets only the commitment of the shuffle while the match runs', async () => {
    const { socket, received } = connect();
    await ask(socket, 'room:join', { playerName: 'x', soloBots: true });
    await sleep(60);
    const meta = received.map((r) => JSON.parse(r) as { fairness?: unknown }).filter((d) => d?.fairness).pop();
    expect(meta!.fairness).toEqual({ commitment: expect.stringMatching(/^[0-9a-f]{64}$/), seed: null });
  });

  it('opens no table for a mistyped code, but still opens and joins real ones', async () => {
    const [host, friend] = [connect(), connect()];
    const wrong = await ask(friend.socket, 'room:join', { roomId: '0000', playerName: 'y' });
    expect(wrong).toEqual({ ok: false, error: 'لا توجد جلسة بهذا الكود' });
    expect(server.roomManager.localRooms().some((r) => r.roomId === '0000')).toBe(false);
    const { roomId } = await ask<{ roomId: string }>(host.socket, 'room:join', { playerName: 'x' });
    expect(await ask(friend.socket, 'room:join', { roomId, playerName: 'y' })).toMatchObject({ ok: true, seat: 1 });
  });

  it('gets a short table list with free seats first, and always the table of its voice channel', async () => {
    const hosts = Array.from({ length: 33 }, () => connect());
    const open = (i: number, more: object = {}) => ask<{ roomId: string }>(hosts[i].socket, 'room:join', { playerName: `p${i}`, ...more });
    // The oldest table, behind a password: the first one to fall off the list
    const { roomId } = await open(0, { discordInstanceId: 'voice-1', password: 'x' });
    await Promise.all(hosts.slice(1).map((_, i) => open(i + 1)));
    const [visitor, friend] = [connect(), connect()];
    const listed: string[][] = [];
    friend.socket.on('rooms:updated', (list: { roomId: string }[]) => listed.push(list.map((r) => r.roomId)));

    const short = await ask<{ roomId: string; hasPassword: boolean }[]>(visitor.socket, 'rooms:list');
    expect(short).toHaveLength(30);
    expect(short.some((r) => r.hasPassword)).toBe(false);
    const own = await ask<{ roomId: string }[]>(friend.socket, 'rooms:list', { discordInstanceId: 'voice-1' });
    expect(own.map((r) => r.roomId)).toContain(roomId);
    expect(own).toHaveLength(31);

    hosts[0].socket.emit('room:leave');
    await vi.waitFor(() => expect(listed.at(-1)).toHaveLength(30), { timeout: 3000 });
    expect(listed.at(-1)).not.toContain(roomId);
  });

  it('gets the table list only in the lobby, and one meta per change at the table', async () => {
    const [player, visitor] = [connect(), connect()];
    const events = { player: [] as string[], visitor: [] as string[] };
    player.socket.onAny((e: string) => events.player.push(e));
    visitor.socket.onAny((e: string) => events.visitor.push(e));
    await ask(visitor.socket, 'rooms:list');
    await ask(player.socket, 'room:join', { playerName: 'x', settings: { turnTimeoutSec: 0 } });
    for (const seat of [1, 2, 3]) await ask(player.socket, 'room:set_seat', { seat, to: 'bot' });
    await sleep(1200);
    expect(events.visitor).toContain('rooms:updated');
    expect(events.player).not.toContain('rooms:updated');

    events.player.length = 0;
    player.socket.emit('game:start');
    await sleep(60);
    expect(events.player).toEqual(['game:state', 'room:meta']);
  });
});

it('leaves tables for others when one address opens many as guests', async () => {
  const server = createKammelhomServer();
  await new Promise<void>((r) => server.httpServer.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  const sockets = Array.from({ length: 60 }, () => createClient(url));
  const open = (s: Socket) => ask(s, 'room:join', { soloBots: true, settings: {} });
  const answers = await Promise.all(sockets.map(open));
  expect(answers.every((a) => a.ok)).toBe(true);
  await sleep(300); // so many new guests at once have to wait a moment
  sockets.push(createClient(url));
  expect((await open(sockets[60])).ok).toBe(false);
  sockets.forEach((s) => s.disconnect());
  await server.close();
}, 20_000);
