import { afterEach, expect, it, vi } from 'vitest';
import { Leagues } from '../src/leagues/leagues.js';
import { Accounts } from '../src/store/accounts.js';
import { MemoryDb } from '../src/store/memoryDb.js';

afterEach(() => void vi.useRealTimers());

it('counts each person once a day, and every match', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T12:00:00Z') });
  const db = new MemoryDb();
  const accounts = new Accounts(db, new Leagues(db));
  await accounts.createGuest('u1');
  await accounts.createGuest('u2');
  await accounts.sync('u1', 'سعد');
  await accounts.sync('u1', 'سعد');
  await accounts.sync('u2', 'خالد');
  await accounts.countStart('friends', ['u1', 'u2']);
  await accounts.countStart('bots', ['u1']);
  await accounts.days.add({ finished: 1 });

  // Past midnight in Riyadh, still the same day in UTC
  vi.setSystemTime(new Date('2026-12-23T21:30:00Z'));
  await accounts.sync('u1', 'سعد');
  await accounts.countStart('quick', ['u1']);
  await accounts.days.add({ waits: { mode: 'ranked', ms: [5000, 10_000] } });
  await accounts.days.add({ waits: { mode: 'ranked', ms: [15_000] } });

  await vi.waitFor(async () =>
    expect(await accounts.days.latest()).toEqual([
      { day: '2026-12-24', visitors: 1, newPlayers: 0, players: 1, started: { quick: 1 }, finished: 0, hours: { 0: 1 }, waits: { ranked: [30, 3] }, returned: 0 },
      { day: '2026-12-23', visitors: 2, newPlayers: 2, players: 2, started: { friends: 1, bots: 1 }, finished: 1, hours: { 15: 2 }, waits: {}, returned: 1 },
    ])
  );
});
