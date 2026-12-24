import type { LiveGame } from '@kammelhom/engine';
import { expect, it } from 'vitest';
import { findLive } from './gameList';

const game = (id: string, names: string[], more: Partial<LiveGame> = {}): LiveGame => ({
  id, kind: 'friends', private: false, phase: 'playing', people: names.map((name) => ({ id: `id-${name}`, name })),
  computers: 0, score: [0, 0], startedAt: 1, lastMoveAt: 1, stuck: false, ...more,
});
const games = [game('4821', ['Badr', 'Nayif']), game('QUICK-1', ['Nabil'], { kind: 'quick', startedAt: 5 }), game('77', ['Lama'], { stuck: true })];
const ids = (more: object) => findLive(games, { text: '', kind: '', stuck: false, ...more }).map((g) => g.id);

it('finds running games by player, code and kind, the stuck ones first', () => {
  expect(ids({})).toEqual(['77', 'QUICK-1', '4821']);
  expect(ids({ text: ' Nayif ' })).toEqual(['4821']);
  expect(ids({ text: 'BA' })).toEqual(['4821']);
  expect(ids({ text: 'id-Nabil'.toLowerCase() })).toEqual([]);
  expect(ids({ text: 'quick-1' })).toEqual(['QUICK-1']);
  expect(ids({ text: '48' })).toEqual([]);
  expect(ids({ kind: 'quick' })).toEqual(['QUICK-1']);
  expect(ids({ stuck: true })).toEqual(['77']);
});
