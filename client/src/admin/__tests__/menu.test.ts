import { staffCan, type StaffRole } from '@kammelhom/engine';
import { expect, it } from 'vitest';
import { findPlaces, groupsFor } from '../menu';

const canAs = (role: StaffRole) => (action: Parameters<typeof staffCan>[1]) => staffCan(role, action);
const sections = (role: StaffRole, site: 'real' | 'dev' = 'real') => groupsFor(canAs(role), site).flatMap((g) => g.items.map((i) => i.section));

it('has every page once, in at most five groups, and only what the role may open', () => {
  expect(new Set(sections('owner', 'dev')).size).toBe(10);
  expect(sections('owner', 'dev')).toHaveLength(10);
  expect(groupsFor(canAs('owner'), 'dev')).toHaveLength(5);
  expect(sections('owner')).not.toContain('tools');
  expect(sections('moderator')).toEqual(['overview', 'reports', 'games', 'history']);
});

it('finds pages and things on them in both languages, and nothing that is closed', () => {
  const find = (text: string, role: StaffRole = 'owner') =>
    findPlaces(text, groupsFor(canAs(role), 'real'), canAs(role), (name) => (name === 'السيرفرات' ? 'Servers' : name)).map((p) => p.at ?? p.section);
  expect(find('serv')).toEqual(['health']);
  expect(find('ممنوعه')).toEqual(['admin-words']);
  expect(find('اخطاء')).toEqual(['admin-errors']);
  expect(find('ديسكورد')).toEqual(['admin-discord']);
  expect(find('ديسكورد', 'admin')).toEqual([]);
  expect(find('كلمات', 'moderator')).toEqual([]);
  expect(find('  ')).toEqual([]);
});
