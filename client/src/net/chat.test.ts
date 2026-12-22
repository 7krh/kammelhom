import { expect, it } from 'vitest';
import { shouldPing } from './chat';

const from = (seat?: 0 | 1, isSystem?: boolean) => ({ id: 'new', senderName: 'x', seat, text: 'x', isSystem, createdAt: 0 });

it('pings once for a new message of someone else, also when the list is full', () => {
  expect(shouldPing(from(1), 'old', 0)).toBe(true);
  expect(shouldPing(from(1), null, 0)).toBe(true); // the first message at this table
  expect(shouldPing(from(1), 'new', 0)).toBe(false);
});

it('stays silent for own and system messages, and for old chat after joining', () => {
  expect(shouldPing(from(0), 'old', 0)).toBe(false);
  expect(shouldPing(from(undefined, true), 'old', 0)).toBe(false);
  expect(shouldPing(from(1), undefined, 0)).toBe(false);
  expect(shouldPing(undefined, null, 0)).toBe(false);
});
