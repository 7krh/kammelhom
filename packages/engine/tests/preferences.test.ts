import { expect, it } from 'vitest';
import { DEFAULT_TABLE_PREFERENCES, validTablePreferences } from '../src/preferences';

it('keeps the looks there are, and no others', () => {
  const camp = { look: 'camp', cardFaces: 'camp', cardBack: 'red', rug: 'blue' };
  expect(validTablePreferences(camp)).toEqual(camp);
  expect(validTablePreferences({ look: 'gone', cardFaces: 1, cardBack: null, rug: 'pink', other: 'camp' })).toEqual({});
  expect(DEFAULT_TABLE_PREFERENCES).toMatchObject({ look: 'clean', cardFaces: 'classic', cardBack: 'black' });
});
