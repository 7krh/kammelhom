import { expect, it } from 'vitest';
import { createNewsReader, groupChat, shouldPing } from './chat';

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

it('shows only what is new, and nothing old after joining or a lost connection', () => {
  const read = createNewsReader<{ id: string }>();
  const list = (...ids: string[]) => ids.map((id) => ({ id }));
  const news = (items: { id: string }[], live = true) => read(items, live).map((item) => item.id);
  expect(news(list('a', 'b'))).toEqual([]);
  const before = list('b', 'c');
  expect(news(before)).toEqual(['c']);
  expect(news(before, false)).toEqual([]);
  expect(news(before)).toEqual([]); // connected again, but the server has not answered yet
  expect(news(list('b', 'c', 'missed'))).toEqual([]);
  expect(news(list('c', 'missed', 'd'))).toEqual(['d']);
});

it('puts messages one person wrote in a row together', () => {
  const chat = [from(1), from(1), from(0), from(undefined, true), from(0)];
  expect(groupChat(chat).map((g) => g.messages.length)).toEqual([2, 1, 1, 1]);
});
