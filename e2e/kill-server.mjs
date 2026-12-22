// Four players on two real server processes. The one that runs their table is killed without warning.
// Needs a build and a running Valkey: VALKEY_URL=redis://127.0.0.1:6379 node e2e/kill-server.mjs
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const entry = fileURLToPath(new URL('../server/dist/index.js', import.meta.url));
const dirs = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`✓ ${what}`);
};
const until = async (test, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(25)) if (await test()) return true;
  return false;
};

// Without DynamoDB each server has its own database, so both start with the same four guests
const sessions = [0, 1, 2, 3].map(() => randomBytes(32).toString('base64url'));
const now = Date.now();
const database = sessions.flatMap((token, i) => [
  {
    ...{ pk: `USER#guest${i}`, sk: 'PROFILE', v: 1, userId: `guest${i}`, displayName: `P${i}`, methods: [] },
    ...{ stats: { played: 0, wins: 0, losses: 0 }, preferences: {}, createdAt: now, lastSeenAt: now },
  },
  { pk: `SESSION#${createHash('sha256').update(token).digest('hex')}`, sk: 'SESSION', v: 1, userId: `guest${i}`, startedAt: now, createdAt: now },
]);

async function startServer(port) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kammelhom-'));
  dirs.push(dir);
  writeFileSync(path.join(dir, 'db.json'), JSON.stringify(database));
  const env = { ...process.env, TABLE_NAME: '', PORT: port, DATA_DIR: dir, DISCORD_ONLY: 'false', SESSION_SECRET: 'test-only-'.repeat(4) };
  const child = spawn(process.execPath, [entry], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  const url = `http://127.0.0.1:${port}`;
  const up = await until(() => fetch(`${url}/api/health`).then((r) => r.ok, () => false), 10_000);
  check(up, `server on port ${port} is up`);
  return { child, url };
}

class Player {
  constructor(session) {
    this.session = session;
  }
  async connect(url, roomId, rejoin) {
    this.url = url;
    this.socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { session: this.session } });
    this.socket.on('game:state', (view) => {
      this.view = view;
      this.seenAt = Date.now();
    });
    await new Promise((done, fail) => this.socket.once('connect', done).once('connect_error', fail));
    return this.socket.timeout(15_000).emitWithAck('room:join', { roomId, rejoin, settings: { turnTimeoutSec: 30 } });
  }
  get hand() {
    return this.view?.round?.myHand.map((c) => c.id).sort().join(' ') ?? '';
  }
}

const servers = [];
try {
  servers.push(...(await Promise.all([startServer(3221), startServer(3222)])));
  const [a, b] = servers;
  const room = `KILL-${Date.now()}`;
  const players = [];
  for (const url of [a.url, b.url, a.url, b.url]) {
    const player = new Player(sessions[players.length]);
    const { ok, seat } = await player.connect(url, room, false);
    check(ok && seat === players.length, `player ${players.length + 1} sits at the table through port ${new URL(url).port}`);
    players.push(player);
  }
  players[0].socket.emit('game:start');
  check(await until(() => players.every((p) => p.hand), 5000), 'everyone has cards');
  await wait(300);
  const hands = players.map((p) => p.hand);
  check(new Set(hands.join(' ').split(' ')).size === hands.join(' ').split(' ').length, 'nobody sees the cards of others');

  const killedAt = Date.now();
  a.child.kill('SIGKILL');
  const answers = await Promise.all([0, 2].map((i) => players[i].connect(b.url, room, true)));
  const seats = answers.map((r) => r.seat).join();
  check(answers.every((r) => r.ok) && seats === '0,2', 'both players of the killed server have their seats back');
  check(await until(() => players.every((p) => p.seenAt > killedAt), 5000), `everyone is playing again after ${((Date.now() - killedAt) / 1000).toFixed(1)} seconds`);
  check(players.every((p, i) => p.hand === hands[i]), 'with the same cards');
  check(players[1].socket.connected && players[3].socket.connected, 'the others never lost their connection');

  for (const p of players) p.socket.emit('game:toggle_auto_play');
  check(await until(() => players.every((p) => p.view.round?.currentTrickIndex >= 2 || p.view.round?.dealNumber > 1), 40_000), 'the match goes on');
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  for (const { child } of servers) child.kill('SIGKILL');
  await wait(200);
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  process.exit();
}
