import type { AddressInfo } from 'node:net';
import { FOREVER } from '@kammelhom/engine';
import type { Socket } from 'socket.io-client';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { config } from '../src/config.js';
import { createKammelhomServer, type KammelhomServerInstance } from '../src/app.js';
import { Sessions } from '../src/auth/sessions.js';
import { Leagues } from '../src/leagues/leagues.js';
import { isFineName, withoutBadWords } from '../src/net/words.js';
import { Accounts } from '../src/store/accounts.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { ask, createClient, sleep } from './helpers.js';

const db = new MemoryDb();
const accounts = new Accounts(db, new Leagues(db));
const sessions = new Sessions(db, accounts);
let server: KammelhomServerInstance;
let url: string;
const open: Socket[] = [];

async function player(name: string, method: 'discord' | 'email' = 'discord') {
  const id = await accounts.signIn({ method, subject: `${method}-${name}`, label: name, name });
  if (method === 'email') await accounts.rename(id, name);
  const token = await sessions.start(id, method);
  const http = async (how: string, path: string, body?: unknown) => {
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    return (await (await fetch(`${url}/api${path}`, { method: how, headers, body: body && JSON.stringify(body) })).json()) as any;
  };
  return { id, http, connect: () => (open.push(createClient(url, token)), open.at(-1)!) };
}

beforeAll(async () => {
  config.adminUserIds.add('discord-Boss');
  server = createKammelhomServer({ db });
  await new Promise<void>((r) => server.httpServer.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
});
afterAll(async () => {
  config.adminUserIds.delete('discord-Boss');
  open.forEach((s) => s.disconnect());
  await server.close();
});

it('is closed to everyone else, also to an admin who came by email', async () => {
  const someone = await player('Someone');
  for (const path of ['/admin/overview', '/admin/reports', '/admin/players?name=a', '/admin/log', `/admin/players/${someone.id}`]) {
    expect(await someone.http('GET', path)).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    expect(await (await fetch(`${url}/api${path}`)).json()).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  }
  expect(await someone.http('POST', `/admin/players/${someone.id}`, { action: 'ban', until: 0 })).toMatchObject({ code: 'NOT_ALLOWED' });
  const boss = await player('Boss');
  const byMail = await sessions.start(boss.id, 'email');
  const res = await fetch(`${url}/api/admin/overview`, { headers: { Authorization: `Bearer ${byMail}` } });
  expect(res.status).toBe(403);
});

it('shows a report with what was said, and bans, mutes and renames with a record', async () => {
  const [boss, bad, good] = [await player('Boss'), await player('Badr'), await player('Good')];
  const [a, b] = [bad.connect(), good.connect()];
  const { roomId } = await ask<{ roomId: string }>(a, 'room:join', { settings: {} });
  await ask(b, 'room:join', { roomId });
  let said: string[] = [];
  b.on('room:meta', (m: { chat: { text: string }[] }) => (said = m.chat.map((c) => c.text)));
  expect((await ask(a, 'chat:send', 'you fuuuck')).ok).toBe(true);
  await vi.waitFor(() => expect(said).toContain('you ***'));
  expect((await ask(b, 'player:report', { seat: 0, reason: 'abuse' })).ok).toBe(true);

  const { reports } = await boss.http('GET', '/admin/reports');
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ about: { id: bad.id, name: 'Badr' }, by: { name: 'Good' }, reason: 'abuse', table: 'friends', said: ['you ***'] });

  // Muted at once, at the table where they sit
  expect(await boss.http('POST', `/admin/players/${bad.id}`, { action: 'mute', until: Date.now() + 60_000 })).toMatchObject({ ok: true });
  expect((await ask(a, 'chat:send', 'hello')).ok).toBe(false);
  expect(await boss.http('POST', `/admin/players/${bad.id}`, { action: 'mute', until: 0 })).toMatchObject({ ok: true });
  expect((await ask(a, 'chat:send', 'hello')).ok).toBe(true);

  // Banned: no other people, but still the computer
  await boss.http('POST', `/admin/players/${bad.id}`, { action: 'ban', until: FOREVER });
  await ask(a, 'room:leave');
  expect(await ask(a, 'room:join', { roomId })).toMatchObject({ ok: false, code: 'BANNED' });
  expect(await ask(a, 'room:join', { settings: {} })).toMatchObject({ ok: false, code: 'BANNED' });
  expect(await ask(a, 'quick:join', {})).toMatchObject({ ok: false, code: 'BANNED' });
  expect(await ask(a, 'queue:join')).toMatchObject({ ok: false, code: 'BANNED' });
  expect((await ask(a, 'room:join', { soloBots: true, settings: {} })).ok).toBe(true);
  expect(await bad.http('PATCH', '/me', { name: 'New' })).toMatchObject({ code: 'BANNED' });

  await boss.http('POST', `/admin/players/${bad.id}`, { action: 'rename', name: 'Player 5' });
  const { player: seen, log } = await boss.http('GET', `/admin/players/${bad.id}`);
  expect(seen).toMatchObject({ name: 'Player 5', bannedUntil: FOREVER });
  expect(log.map((l: { action: string }) => l.action)).toEqual(['rename', 'ban', 'mute', 'mute']);
  expect(log[0]).toMatchObject({ by: 'Boss', oldName: 'Badr' });
  expect((await boss.http('GET', '/admin/log')).log).toHaveLength(4);
  expect((await boss.http('GET', '/admin/players?name=player')).players.map((p: { id: string }) => p.id)).toEqual([bad.id]);

  await boss.http('POST', '/admin/reports/close', { id: reports[0].id });
  expect(await boss.http('GET', '/admin/overview')).toMatchObject({ ok: true, reports: 0 });
  // Not even an admin bans an admin
  expect(await boss.http('POST', `/admin/players/${boss.id}`, { action: 'ban', until: FOREVER })).toMatchObject({ code: 'NOT_ALLOWED' });
  await sleep(0);
});

it('refuses bad names and ours, and leaves good words alone', async () => {
  for (const name of ['Fuck you', 'f.u.c.k', 'شَرْمُوطة', 'شـرمـوط', 'Admin', 'كمّلهم', 'Kammelhom Team', 'يا زب']) expect(isFineName(name), name).toBe(false);
  for (const name of ['زبدة', 'عبدالله', 'Dickson', 'كسرى', 'مكسب', 'زبيدي', 'Nigeria', 'Essex', 'أبو نايف', 'تكنيك', 'خالد 7', 'A B C']) expect(isFineName(name), name).toBe(true);
  expect(withoutBadWords('العب زين يا بطل، كسرت الكاسة')).toBe('العب زين يا بطل، كسرت الكاسة');
  const someone = await player('Plain');
  expect(await someone.http('PATCH', '/me', { name: 'fuck' })).toMatchObject({ code: 'BAD_NAME' });
  expect((await accounts.get((await player('whore')).id))!.displayName).toBe('لاعب');
});
