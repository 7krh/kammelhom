import type { AddressInfo } from 'node:net';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sessions } from '../src/auth/sessions.js';
import { Leagues } from '../src/leagues/leagues.js';
import { Accounts } from '../src/store/accounts.js';
import { MemoryDb } from '../src/store/memoryDb.js';

vi.hoisted(() => {
  Object.assign(process.env, {
    SESSION_SECRET: 'test-only-'.repeat(4),
    PUBLIC_URL: 'http://dev.test',
    DISCORD_CLIENT_ID: '111',
    DISCORD_CLIENT_SECRET: 'discord-secret',
    DISCORD_ONLY: 'false',
    DEVELOPERS_ONLY: 'true',
    DEVELOPER_IDS: '42, 43',
    REAL_SITE_URL: 'https://real.test/',
  });
});
const { createKammelhomServer } = await import('../src/app.js');

let url: string;
let close: () => Promise<void>;
let sessionFor: (method: 'discord' | 'google', subject: string) => Promise<string>;
let guest: () => Promise<string>;

beforeEach(async () => {
  const db = new MemoryDb();
  const accounts = new Accounts(db, new Leagues(db));
  const sessions = new Sessions(db, accounts);
  sessionFor = async (method, subject) => sessions.start(await accounts.signIn({ method, subject, name: 'x' }), method);
  guest = async () => sessions.start(await accounts.createGuest());
  const server = createKammelhomServer({ db });
  await new Promise<void>((done) => server.httpServer.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  close = server.close;
});
afterEach(() => close());

const open = (path: string, session?: string, headers: Record<string, string> = {}) =>
  fetch(url + path, {
    redirect: 'manual',
    headers: { accept: 'text/html', ...(session && { cookie: `session=${session}` }), ...headers },
  });
const goesTo = async (path: string, session?: string) => (await open(path, session)).headers.get('location');
const connects = (session: string, extraHeaders = {}) =>
  new Promise<boolean>((done) => {
    const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { session }, extraHeaders });
    socket.once('connect', () => (socket.close(), done(true))).once('connect_error', () => (socket.close(), done(false)));
  });

it('asks strangers and guests to sign in, and shows them nothing', async () => {
  for (const session of [undefined, await guest()]) {
    expect(await goesTo('/', session)).toBe('/api/auth/discord/start');
    for (const path of ['/api/config', '/API/config', '/api/ranked', '/api//me']) expect((await open(path, session)).status).toBe(403);
  }
  expect((await fetch(`${url}/api/session`, { method: 'POST' })).status).toBe(403);
  expect(await connects(await guest())).toBe(false);
  expect((await open('/api/health')).status).toBe(200);
  expect(await goesTo('/api/auth/discord/start')).toContain('https://discord.com/');
});

it('does not send a failed sign-in round in circles', async () => {
  const res = await open('/?signin=failed');
  expect([res.status, res.headers.get('location')]).toEqual([403, null]);
});

it('sends other accounts to the real site', async () => {
  for (const session of [await sessionFor('discord', '7'), await sessionFor('google', '42')]) {
    expect(await goesTo('/', session)).toBe('https://real.test/');
    expect((await open('/api/me', session)).status).toBe(403);
    expect(await connects(session)).toBe(false);
  }
});

it('lets developers in, and whoever CloudFront opened the door for', async () => {
  const session = await sessionFor('discord', '43');
  expect((await open('/api/me', session)).status).toBe(200);
  expect(await connects(session)).toBe(true);
  expect((await open('/api/config', undefined, { 'x-dev-door': 'open' })).status).toBe(200);
  expect(await connects(await guest(), { 'x-dev-door': 'open' })).toBe(true);
});
