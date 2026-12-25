// Four players meet at one table on a real address, through CloudFront. Run after every deploy:
//   BASE_URL=https://... DEVELOPER_KEY=... node e2e/live-check.mjs
import { io } from 'socket.io-client';

const { BASE_URL: url, DEVELOPER_KEY: key = '' } = process.env;
const headers = key ? { cookie: `dev_key=${key}` } : {};
const check = (ok, what) => {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`✓ ${what}`);
};
const until = async (test, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (test()) return true;
  return false;
};
const handOf = (p) => p.view?.round?.myHand.map((c) => c.id).sort().join(' ') ?? '';

async function connect(player, roomId, rejoin) {
  const socket = io(url, { transports: ['websocket'], forceNew: true, extraHeaders: headers, auth: { session: player.session } });
  player.socket = socket;
  player.view = null;
  socket.on('game:state', (view) => (player.view = view));
  await new Promise((done, fail) => {
    socket.once('connect', done).once('connect_error', fail);
    setTimeout(() => fail(new Error('no connection after 10 seconds')), 10_000);
  });
  return socket.timeout(15_000).emitWithAck('room:join', { roomId, rejoin, isPrivate: true, settings: { turnTimeoutSec: 30 } });
}

try {
  if (key) {
    for (const path of ['/api/me', '/server/api/me', '/api/admin/overview']) {
      check((await fetch(url + path, { headers: { 'x-dev-door': 'open' } })).status === 403, `strangers are refused at ${path}`);
    }
    const door = await fetch(url, { headers: { accept: 'text/html' }, redirect: 'manual' });
    check(door.headers.get('location') === '/api/door/start', 'and are sent to the real site for a pass');
  }
  const page = await fetch(url, { headers });
  check(page.ok && (await page.text()).includes('/assets/'), 'the page opens');

  const [wrong, admin] = await Promise.all(['/nothing-here', '/admin'].map((path) => fetch(url + path, { headers })));
  check(wrong.status === 404 && (await wrong.clone().text()).includes('<h1>'), 'a wrong address says so');
  check(admin.status === 404 && (await admin.text()) === (await wrong.text()), 'and to strangers, the admin page is one');
  check((await fetch(`${url}/api/admin/overview`, { headers })).status === 404, 'its answers too');
  for (const door of ['/api', '/server/api']) {
    const health = await fetch(`${url}${door}/health`, { headers });
    check(health.ok && (await health.json()).ok, `${door} answers`);
  }
  let live;
  for (let i = 0; i < 12 && live?.offline !== false; i++) {
    if (i) await new Promise((r) => setTimeout(r, 5_000));
    live = await (await fetch(`${url}/api/live`, { headers })).json();
  }
  check(live.offline === false, 'the pages know that the game server is up');

  const roomId = `CHECK-${Date.now()}`;
  const players = [];
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${url}/api/session`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: 'activity' }), // the only kind that gets the token itself
    });
    const player = { session: (await res.json()).session };
    players.push(player);
    check((await connect(player, roomId, false)).seat === i, `player ${i + 1} sits at the table`);
  }
  const { extensions } = players[0].socket.io.engine.transport.ws;
  check(extensions.includes('permessage-deflate'), 'messages are compressed on the way');
  players[0].socket.emit('game:start');
  check(await until(() => players.every(handOf)), 'everyone has cards');
  const cards = players.map(handOf).join(' ').split(' ');
  check(new Set(cards).size === cards.length, 'nobody sees the cards of others');

  const before = handOf(players[2]);
  players[2].socket.disconnect();
  check((await connect(players[2], roomId, true)).seat === 2, 'a player who drops gets the same seat back');
  check(await until(() => handOf(players[2]) === before), 'with the same cards');
  for (const { socket } of players) socket.emit('room:leave');
  await new Promise((r) => setTimeout(r, 300));
  process.exit(0);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
