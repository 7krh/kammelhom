import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isLiveResting, setLiveResting, watchLive } from './resting';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { onLine: true });
  setLiveResting(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('rests after a while without a connection, and is back at once', () => {
  const live = watchLive();
  live.lost();
  vi.advanceTimersByTime(9000);
  live.lost(); // every failed try says so again
  expect(isLiveResting()).toBe(false);
  vi.advanceTimersByTime(3000);
  expect(isLiveResting()).toBe(true);
  live.back();
  expect(isLiveResting()).toBe(false);
  vi.advanceTimersByTime(60_000);
  expect(isLiveResting()).toBe(false);
});

it('says nothing about a short break, or while this device has no internet', () => {
  const live = watchLive();
  live.lost();
  vi.advanceTimersByTime(3000);
  live.back();
  vi.advanceTimersByTime(10_000);
  expect(isLiveResting()).toBe(false);

  vi.stubGlobal('navigator', { onLine: false });
  live.lost();
  vi.advanceTimersByTime(30_000);
  expect(isLiveResting()).toBe(false);
  vi.stubGlobal('navigator', { onLine: true });
  vi.advanceTimersByTime(12_000);
  expect(isLiveResting()).toBe(true);
  live.back();
});
