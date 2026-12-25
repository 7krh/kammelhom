import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { liveOf } from '../liveState';
import { openStaffLine } from '../staffLine';

type Take = (what?: unknown) => void;
const { sockets, api } = vi.hoisted(() => ({
  sockets: [] as { pass: string; hear: (name: string, what?: unknown) => void; isOpen: boolean }[],
  api: vi.fn(),
}));
vi.mock('../../discord/sdk', () => ({ serverUrl: (path: string) => path }));
vi.mock('../../online/api', () => ({ api }));
vi.mock('socket.io-client', () => ({
  io: (_name: string, { auth }: { auth: { pass: string } }) => {
    let takes: [string, Take][] = [];
    const socket = { pass: auth.pass, isOpen: true, hear: (name: string, what?: unknown) => takes.filter(([n]) => n === name).forEach(([, take]) => take(what)) };
    sockets.push(socket);
    return {
      on: (name: string, take: Take) => void takes.push([name, take]),
      off: () => void (takes = []),
      disconnect: () => void (socket.isOpen = false),
    };
  },
}));

const line = () => {
  const [onLive, onOver, take] = [vi.fn(), vi.fn(), vi.fn()];
  return { onLive, onOver, take, close: openStaffLine({ on: { 'staff:games': take }, onLive, onOver }) };
};
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { visibilityState: 'visible' });
  sockets.length = 0;
  let passes = 0;
  api.mockReset().mockImplementation(async () => ({ ok: true, pass: `pass-${++passes}` }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('brings a new pass for every connection', async () => {
  const { onLive, take, close } = line();
  await settle();
  sockets[0].hear('connect');
  sockets[0].hear('staff:games', { games: [], silent: 0 });
  expect(take).toHaveBeenCalledOnce();
  expect(onLive).toHaveBeenLastCalledWith(true);
  sockets[0].hear('disconnect');
  expect(onLive).toHaveBeenLastCalledWith(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(sockets.map((s) => s.pass)).toEqual(['pass-1', 'pass-2']);
  close();
  expect(sockets[1].isOpen).toBe(false);
});

it('keeps trying while the server is down, but not more than about every 15 seconds', async () => {
  const { close } = line();
  await settle();
  for (let i = 0; i < 6; i++) {
    sockets.at(-1)!.hear('connect_error', new Error('websocket error'));
    await vi.advanceTimersByTimeAsync(15_000);
  }
  expect(sockets).toHaveLength(7);
  sockets.at(-1)!.hear('connect_error', new Error('websocket error'));
  await vi.advanceTimersByTimeAsync(7000);
  expect(sockets).toHaveLength(7);
  close();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sockets).toHaveLength(7);
});

it.each(['NOT_FOUND', 'NOT_ALLOWED'] as const)('stops for good after %s', async (code) => {
  const { onOver } = line();
  await settle();
  sockets[0].hear('connect');
  sockets[0].hear('staff:over', { code });
  sockets[0].hear('disconnect');
  await vi.advanceTimersByTimeAsync(120_000);
  expect(onOver.mock.calls).toEqual([[code]]);
  expect(sockets).toHaveLength(1);
});

it('spends no pass while nobody looks', async () => {
  vi.stubGlobal('document', { visibilityState: 'hidden' });
  const { close } = line();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(api).not.toHaveBeenCalled();
  vi.stubGlobal('document', { visibilityState: 'visible' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(sockets).toHaveLength(1);
  close();
});

it('falls back to the API: offline with the last sign of life, and no old numbers', () => {
  const counts = { people: 4, tables: 1, waiting: { ranked: 0, quick: 0 } };
  expect(liveOf({ live: true, counts }, false, { offline: true })).toMatchObject({ live: true, offline: false, counts });
  const lost = liveOf({ live: false, lastAt: 500, counts }, true, { seenAt: 900 });
  expect(lost).toEqual({ live: false, offline: true, seenAt: 900 });
  // A short break is not yet offline, and the API may know it first
  expect(liveOf({ live: false }, false).offline).toBe(false);
  expect(liveOf({ live: false }, false, { offline: true }).offline).toBe(true);
});
