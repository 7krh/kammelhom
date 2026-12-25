import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLiveResting } from '../net/resting';
import { isBusy, isHarmless, throughDoors, type Door } from './doors';

type Reply = Response | Error | { afterMs: number; res: Response };
const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });
const fine = () => json(200, { ok: true });
const full = () => json(429, { message: 'Too Many Requests' });
const noRoom = () => json(503, { message: 'Service Unavailable' });
const page = (status: number) => new Response('<html>CloudFront</html>', { status });

/** Asks with these replies in turn, and says through which doors it went. */
async function ask(method: string, replies: Reply[], path = '/me') {
  const doors: Door[] = [];
  const asking = throughDoors(isHarmless(method, path), async (door) => {
    doors.push(door);
    const reply = replies[Math.min(doors.length, replies.length) - 1];
    if (reply instanceof Error) throw reply;
    if (reply instanceof Response) return reply.clone();
    await new Promise((ok) => setTimeout(ok, reply.afterMs));
    return reply.res;
  }).then(({ res }) => res.status, (err: Error) => err.message);
  await vi.runAllTimersAsync();
  return { doors, result: await asking };
}

beforeEach(() => {
  vi.useFakeTimers();
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  setLiveResting(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('what may already have been done is never sent again', () => {
  const unclear: [string, Reply][] = [
    ['no connection', new Error('Failed to fetch')],
    ['502', page(502)],
    ['504', page(504)],
    ['503 of CloudFront', page(503)],
    ['500 after a crash', json(500, { message: 'Internal Server Error' })],
    ['503 after waiting for an answer', { afterMs: 29_000, res: noRoom() }],
    ['429 with a page', page(429)],
  ];
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    it.each(unclear)(`${method}: %s`, async (_name, reply) => {
      expect((await ask(method, [reply, fine()])).doors).toEqual(['']);
    });
  }

  it('stops as soon as one try is unclear, also after a refused one', async () => {
    expect(await ask('POST', [full(), page(502), fine()])).toEqual({ doors: ['', '/server'], result: 502 });
  });
});

describe('the session at the start of a page', () => {
  it.each([['no connection', new Error('x')], ['500', page(500)], ['502', page(502)], ['503', page(503)], ['504', page(504)]])(
    'is asked for again after %s',
    async (_name, reply) => {
      expect(await ask('POST', [reply, fine()], '/session')).toEqual({ doors: ['', '/server'], result: 200 });
    }
  );

  it('is the only change that may be sent twice', () => {
    const others = [
      '/token', '/door/pass', '/dev/pass', '/me', '/me/told', '/auth/logout', '/auth/password/register', '/auth/email/start',
      '/leagues', '/admin/restart', '/admin/live-pass', '/session/x', '/admin/session',
    ];
    for (const path of others) expect(isHarmless('POST', path), path).toBe(false);
    for (const method of ['PUT', 'PATCH', 'DELETE']) expect(isHarmless(method, '/session'), method).toBe(false);
  });
});

describe('what surely never ran goes through the other door', () => {
  it.each([['429', full()], ['503 at once', noRoom()]])('POST: %s', async (_name, reply) => {
    expect(await ask('POST', [reply, fine()])).toEqual({ doors: ['', '/server'], result: 200 });
  });

  it('gives up after a few tries', async () => {
    const { doors, result } = await ask('POST', [full()]);
    expect(result).toBe(429);
    expect(doors).toEqual(['', '/server', '', '/server', '']);
  });

  it('stays at the first door while the game server rests', async () => {
    setLiveResting(true);
    expect((await ask('POST', [full(), full(), fine()])).doors).toEqual(['', '', '']);
  });
});

describe('our own answers', () => {
  it.each([
    [429, 'LIMIT'], [503, 'UNAVAILABLE'], [503, 'NOT_CONFIGURED'], [403, 'NOT_ALLOWED'], [401, 'SIGN_IN_REQUIRED'],
  ])('%i %s is not asked again', async (status, code) => {
    for (const method of ['GET', 'POST']) {
      expect(await ask(method, [json(status, { ok: false, code }), fine()])).toEqual({ doors: [''], result: status });
    }
  });
});

describe('reading', () => {
  it.each([['no connection', new Error('x')], ['502', page(502)], ['500', page(500)], ['504', page(504)], ['429', full()]])(
    'goes on after %s',
    async (_name, reply) => {
      expect(await ask('GET', [reply, fine()])).toEqual({ doors: ['', '/server'], result: 200 });
    }
  );

  it('throws when nobody ever answered', async () => {
    expect(await ask('GET', [new Error('gone')])).toMatchObject({ result: 'gone' });
  });

  it('shows a broken door to the next request, which starts at the other one', async () => {
    await ask('GET', [page(502), fine()]);
    expect((await ask('POST', [fine()])).doors).toEqual(['/server']);
    vi.advanceTimersByTime(31_000);
    expect((await ask('POST', [fine()])).doors).toEqual(['']);
  });
});

it('says it is busy only after a second, and stops with the answer', async () => {
  let isFull = true;
  const asking = throughDoors(true, async () => (isFull ? full() : fine()));
  await vi.advanceTimersByTimeAsync(900);
  expect(isBusy()).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  expect(isBusy()).toBe(true);
  isFull = false;
  await vi.runAllTimersAsync();
  expect((await asking).res.status).toBe(200);
  expect(isBusy()).toBe(false);
});
