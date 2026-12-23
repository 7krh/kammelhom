import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { config } from '../src/config.js';
import { GATEWAY } from '../src/discord/gateway.js';
import { Greeter, GREETER } from '../src/discord/greeter.js';
import type { CallDiscord } from '../src/discord/rest.js';
import { MemoryDb } from '../src/store/memoryDb.js';
import { sleep } from './helpers.js';

const SERVER = '100';
const PLAY_ROLE = '1585100812865241138';
const kept = { gateway: { ...GATEWAY }, greeter: { ...GREETER }, publicUrl: config.publicUrl };

let discord: WebSocketServer;
let db: MemoryDb;
let greeters: Greeter[];
/** What the fake Discord got: identify and resume packets, and calls. */
let hellos: { op: number; d: any }[];
let calls: { method: string; path: string; body: any }[];
let refuseRoles: boolean;
let acks: boolean;
let onHello: (ws: WebSocket, op: number) => void;

const call = (async (method: string, path: string, body?: unknown) => {
  calls.push({ method, path, body });
  if (path.endsWith('/roles')) {
    return [
      { id: SERVER, name: '@everyone', permissions: '1024' },
      { id: PLAY_ROLE, name: 'Play ping', permissions: '1024' },
      { id: '7', name: 'Update ping', permissions: '8' }, // an administrator role
    ];
  }
  if (refuseRoles && path.includes('/members/')) throw new Error(`Discord answered 403 to ${method} ${path}`);
}) as CallDiscord;

const start = () => {
  const greeter = new Greeter({ token: 'test', call, db, serverId: SERVER });
  greeters.push(greeter);
  greeter.start();
  return greeter;
};
const tell = (t: string, d: unknown, s = 5) =>
  discord.clients.forEach((ws) => ws.send(JSON.stringify({ op: 0, t, s, d })));
const join = (userId: string, more = {}) =>
  tell('MESSAGE_CREATE', { id: `m${userId}`, type: 7, channel_id: '9', guild_id: SERVER, author: { id: userId }, ...more });
const press = (roles: string[], button = 'ping:play') =>
  tell('INTERACTION_CREATE', {
    id: 'i', token: 'secret', application_id: 'app', guild_id: SERVER,
    data: { custom_id: button }, member: { user: { id: '1' }, roles },
  });
const welcomes = () => calls.filter((c) => c.path === '/channels/9/messages').map((c) => c.body);
const answers = () => calls.filter((c) => c.method === 'PATCH').map((c) => c.body.content);
const until = (check: () => boolean) => vi.waitUntil(check, { timeout: 2000, interval: 5 });

beforeEach(async () => {
  discord = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((ok) => discord.once('listening', ok));
  const url = `ws://127.0.0.1:${(discord.address() as AddressInfo).port}`;
  Object.assign(GATEWAY, { url, firstWaitMs: 10 });
  Object.assign(GREETER, { lookEveryMs: 20, leaseMs: 200, gapMs: 5 });
  config.publicUrl = 'https://game.test';
  db = new MemoryDb();
  [greeters, hellos, calls, refuseRoles, acks] = [[], [], [], false, true];
  onHello = (ws, op) =>
    ws.send(
      JSON.stringify(
        op === 2
          ? { op: 0, s: 1, t: 'READY', d: { session_id: 'session', resume_gateway_url: url } }
          : { op: 0, s: 6, t: 'RESUMED', d: {} }
      )
    );
  discord.on('connection', (ws) => {
    ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 40 } }));
    ws.on('message', (raw) => {
      const packet = JSON.parse(String(raw));
      if (packet.op === 1) return void (acks && ws.send(JSON.stringify({ op: 11 })));
      hellos.push(packet);
      onHello(ws, packet.op);
    });
  });
});

afterEach(async () => {
  greeters.forEach((g) => g.close());
  discord.clients.forEach((ws) => ws.terminate());
  await new Promise((ok) => discord.close(ok));
  Object.assign(GATEWAY, kept.gateway);
  Object.assign(GREETER, kept.greeter);
  config.publicUrl = kept.publicUrl;
  vi.restoreAllMocks();
});

it('welcomes a new member once, and nobody else', async () => {
  start();
  await until(() => hellos.length === 1);
  expect(hellos[0].d.intents).toBe(513);
  join('1');
  join('1');
  join('2', { author: { id: '2', bot: true } });
  join('3', { guild_id: '200' });
  join('4', { type: 0 });
  await until(() => welcomes().length > 0);
  await sleep(60);
  expect(welcomes()).toHaveLength(1);
  const [message] = welcomes();
  expect(message.allowed_mentions).toEqual({ users: ['1'], replied_user: false });
  expect(message.message_reference.message_id).toBe('m1');
  // Not the update button: its role allows too much here
  expect(message.components[0].components.map((b: any) => b.custom_id)).toEqual(['play', 'ping:play']);
});

it('goes silent when a crowd joins', async () => {
  GREETER.gapMs = 60;
  start();
  await until(() => hellos.length === 1);
  for (let i = 0; i < 30; i++) join(`${i}`);
  await sleep(200);
  expect(welcomes()).toHaveLength(1);
});

it('lets one server listen, and another take over', async () => {
  const first = start();
  await until(() => hellos.length === 1);
  start();
  await sleep(100);
  expect(hellos).toHaveLength(1);
  first.close();
  await until(() => hellos.length === 2);
  await until(() => discord.clients.size === 1);
  join('1');
  await until(() => welcomes().length === 1);
});

it('takes over when the holder vanished', async () => {
  await db.write({ put: { pk: 'DISCORD', sk: 'GREETER', holder: 'gone', until: Date.now() + 100 } as any });
  start();
  await sleep(50);
  expect(hellos).toHaveLength(0);
  await until(() => hellos.length === 1);
});

it('resumes after a drop and after missing heartbeats, and starts anew when the session is gone', async () => {
  start();
  await until(() => hellos.length === 1);
  tell('TYPING_START', {}, 5);
  await sleep(20);
  discord.clients.forEach((ws) => ws.terminate());
  await until(() => hellos.length === 2);
  expect(hellos[1]).toMatchObject({ op: 6, d: { session_id: 'session', seq: 5 } });
  acks = false;
  await until(() => hellos.length === 3);
  acks = true;
  expect(hellos[2].op).toBe(6);
  discord.clients.forEach((ws) => ws.send(JSON.stringify({ op: 9, d: false })));
  await until(() => hellos.length === 4);
  expect(hellos[3].op).toBe(2);
});

it('stops for good when Discord refuses the token', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  onHello = (ws) => ws.close(4004);
  start();
  await until(() => error.mock.calls.length > 0);
  await sleep(150);
  expect(hellos).toHaveLength(1);
  expect(error).toHaveBeenCalledTimes(1);
  expect(await db.get({ pk: 'DISCORD', sk: 'GREETER' })).toBeNull();
});

it('does not use up the new sessions of a day', async () => {
  const sk = `IDENTIFY#${new Date().toISOString().slice(0, 10)}`;
  await db.write({ put: { pk: 'DISCORD', sk, count: 400 } as any });
  start();
  await sleep(150);
  expect(hellos).toHaveLength(0);
});

it('opens the game inside Discord', async () => {
  start();
  await until(() => hellos.length === 1);
  press([], 'play');
  await until(() => calls.length > 0);
  await sleep(20);
  expect(calls).toMatchObject([{ method: 'POST', path: '/interactions/i/secret/callback', body: { type: 12 } }]);
});

it('gives the role, takes it back, and answers politely when it may not', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  start();
  await until(() => hellos.length === 1);
  press([]);
  await until(() => answers().length === 1);
  press([PLAY_ROLE]);
  await until(() => answers().length === 2);
  refuseRoles = true;
  press([]);
  await until(() => answers().length === 3);
  expect(calls[0]).toMatchObject({ path: '/interactions/i/secret/callback', body: { type: 5, data: { flags: 64 } } });
  expect(calls.filter((c) => c.path.includes('/members/')).map((c) => c.method)).toEqual(['PUT', 'DELETE', 'PUT']);
  expect(answers()[0]).toContain('is on');
  expect(answers()[1]).toContain('is off');
  expect(answers()[2]).toContain('try later');
  expect(warn).toHaveBeenCalledWith('[discord] ping role not changed:', 'Discord answered 403');
});
