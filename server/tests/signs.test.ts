import type { IncomingMessage } from 'node:http';
import { expect, it, vi } from 'vitest';
import { DUELS_MANY } from '@kammelhom/engine';
import { Leagues } from '../src/leagues/leagues.js';
import { Networks } from '../src/net/networks.js';
import { Matches, newMatchId } from '../src/ranked/matches.js';
import type { Four } from '../src/ranked/matchmaker.js';
import { Seasons } from '../src/ranked/seasons.js';
import { Accounts, newProfile } from '../src/store/accounts.js';
import { MemoryDb } from '../src/store/memoryDb.js';

const from = (address: string, headers: Record<string, string> = {}) =>
  ({ headers: { 'cloudfront-viewer-country': 'SA', ...headers }, socket: { remoteAddress: address } }) as unknown as IncomingMessage;

it('remembers networks without the address, and nothing of the Activity', async () => {
  const db = new MemoryDb();
  const networks = new Networks(db);
  networks.note('a', from('10.1.2.3'));
  networks.note('a', from('10.9.9.9', { 'cloudfront-viewer-country': '<b>' }));
  networks.note('b', from('10.1.2.3'));
  networks.note('c', from('10.1.2.3', { origin: 'https://1.discordsays.com' }));
  await vi.waitFor(async () => expect(await networks.of('a')).toHaveLength(2));
  const seen = await networks.of('a');
  expect(seen.map((n) => [n.country, n.others]).sort()).toEqual([[undefined, []], ['SA', ['b']]].sort());
  expect(await networks.of('c')).toEqual([]);
  expect([await networks.shared('a', 'b'), await networks.shared('a', 'c')]).toEqual([true, false]);
  expect(JSON.stringify((await db.query('NETS#a')).items)).not.toContain('10.1.2');

  for (let i = 0; i < 12; i++) networks.note(`x${i}`, from('10.1.2.3'));
  await vi.waitFor(async () => expect((await networks.of('b'))[0]).toMatchObject({ crowded: true }));
  expect((await networks.of('b'))[0].others).toHaveLength(10);

  // In the download, and gone with the account
  const accounts = new Accounts(db, new Leagues(db));
  await db.write({ put: { ...newProfile('a', 'A'), methods: [{ method: 'discord', subject: 'a', label: 'a' }], ttl: undefined } });
  expect((await accounts.export('a')).filter((i) => i.sk === 'NETWORK')).toHaveLength(2);
  await accounts.requestDeletion('a');
  await accounts.removeDue(Date.now() + 8 * 86_400_000);
  expect(await networks.of('a')).toEqual([]);
});

it('points at two who meet often with always the same winner, until staff looked', async () => {
  const db = new MemoryDb();
  const seasons = new Seasons(db, 3);
  const matches = new Matches(db, seasons);
  const season = (await seasons.current())!;
  // z and a are always against each other, the others change
  const play = async (i: number, winner: 'us' | 'them') => {
    const four = ['z', 'a', `p${i}`, `q${i}`].map((userId) => ({ userId, mu: 1000, sigma: 250, partners: [], since: 0 }));
    const id = newMatchId();
    await matches.start(id, four as unknown as Four, 9, season);
    await matches.finish(id, { winner, left: [], score: winner === 'us' ? [160, 90] : [90, 160], seed: 's' });
  };
  for (let i = 1; i < DUELS_MANY; i++) await play(i, 'us');
  expect(await matches.oddPairs()).toEqual([]);
  await play(20, 'us');
  expect(await matches.oddPairs()).toEqual([{ id: 'a#z', winner: 'z', loser: 'a', games: 8, wins: 8 }]);
  await play(21, 'them');
  expect(await matches.oddPairs()).toEqual([]);
  await play(22, 'us');
  expect(await matches.oddPairs()).toMatchObject([{ games: 10, wins: 9 }]);
  expect(await matches.clearPair('a#z')).toBe(true);
  expect(await matches.clearPair('a#nobody')).toBe(false);
  expect(await matches.oddPairs()).toEqual([]);
  await play(23, 'us');
  expect(await matches.oddPairs()).toEqual([]);
});
