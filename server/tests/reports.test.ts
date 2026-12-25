import { beforeEach, expect, it, vi } from 'vitest';
import type { GitHub } from '../src/reports/github.js';
import { fingerprintOf, issueFor, parseReport, Reports } from '../src/reports/reports.js';
import { MemoryDb } from '../src/store/memoryDb.js';

const details = { version: 'abc123', screen: 'table', language: 'ar', device: 'Chrome 142, Windows' };
const crash = (error: string) => parseReport({ kind: 'crash', text: '', details: { ...details, error } })!;
const bug = (text: string) => parseReport({ kind: 'bug', text, details })!;

type Issue = Parameters<GitHub['createIssue']>[0];
let db: MemoryDb;
let issues: Issue[];
let comments: string[];
let isDown: boolean;
let github: GitHub;
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  [db, issues, comments, isDown] = [new MemoryDb(), [], [], false];
  github = {
    createIssue: async (issue) => {
      if (isDown) throw new Error('GitHub: HTTP 503');
      return issues.push(issue);
    },
    comment: async (_issue, body) => void comments.push(body),
  };
});
const settled = () => new Promise((done) => setTimeout(done, 30));

it('removes whatever could identify a player or let someone in', () => {
  const secrets = [
    'saad@mail.test', '192.168.1.20', '2001:db8:85a3::8a2e:370:7334', '3f2b8c1e-7a4d-4c0f-9b1a-2d3e4f5a6b7c',
    '123456789012345678', '+966 50 123 4567', 'Zk3vQ9xW2mN8bT5rY7uP1sD4fG6hJ0kLqWeRtYuIoPa', 'hunter22', 'code=99', 'AB12-CD34-EF56-GH78',
  ];
  const text = `Mail saad@mail.test from 192.168.1.20 or 2001:db8:85a3::8a2e:370:7334, id 3f2b8c1e-7a4d-4c0f-9b1a-2d3e4f5a6b7c
    and 123456789012345678, call +966 50 123 4567, Bearer Zk3vQ9xW2mN8bT5rY7uP1sD4fG6hJ0kLqWeRtYuIoPa password: hunter22 and AB12-CD34-EF56-GH78
    at https://game.test/api/auth/google/callback?code=99&state=1`;
  const { body } = issueFor({ report: bug(text) });
  for (const secret of secrets) expect(body).not.toContain(secret);
  const kept = 'TypeError: session expired at PlayingCardFace (https://game.test/assets/index-Ab12Cd34.js:10:523)';
  expect(crash(kept).details.error).toBe(kept);
});

it('lets player text neither ping, link nor format', () => {
  const nasty = 'hi @owner\n```\n</details><img src=x onerror=alert(1)> #1 [x](https://evil.test)\n````\r\u2028@team';
  const { title, body, labels } = issueFor({ report: bug(nasty) });
  expect(title).toBe('Bug: hi owner');
  expect(labels).toEqual(['from-players', 'bug']);
  const lines = body.split('\n');
  const fences = lines.flatMap((line, i) => (/^> `{5}/.test(line) ? [i] : []));
  expect(fences.length).toBe(2);
  const inside = lines.flatMap((line, i) => (/@|<img|evil/.test(line) ? [i] : []));
  expect(inside.length).toBeGreaterThan(0);
  for (const i of inside) expect(i > fences[0] && i < fences[1]).toBe(true);
});

it('refuses reports without content or of an unknown kind', () => {
  for (const bad of [null, 7, {}, { kind: 'cheating', text: 'x' }, { kind: 'bug', text: '  ' }, { kind: 'bug', text: {} }]) {
    expect(parseReport(bad)).toBeNull();
  }
  expect(bug('x'.repeat(9000)).text.length).toBeLessThanOrEqual(2000);
});

it('makes one issue for a crash that happens often, and comments seldom', async () => {
  const reports = new Reports(db, github);
  const error = (n: number) => `TypeError: x is null\n at play (https://game.test/assets/index-Ab12Cd3${n}.js:1:${n}00)`;
  await reports.add(crash(error(1)));
  await settled();
  await Promise.all(Array.from({ length: 6 }, (_, i) => reports.add(crash(error(i)))));
  for (let i = 0; i < 9; i++) await reports.add(crash(error(i)));
  await settled();
  expect(issues.length).toBe(1);
  expect(issues[0].title).toBe('Crash: TypeError: x is null');
  expect(comments).toEqual(['Reported 10 times.']);
  expect(fingerprintOf('other')).not.toBe(fingerprintOf(error(1)));
});

it('keeps reports while GitHub is down, and sends each once', async () => {
  isDown = true;
  const reports = new Reports(db, github);
  await reports.add(bug('first'));
  await settled();
  isDown = false;
  await reports.sendWaiting();
  expect(issues).toEqual([]); // not its turn yet
  const later = Date.now() + 6 * 60_000;
  await Promise.all([reports.sendWaiting(later), new Reports(db, github).sendWaiting(later)]);
  await reports.sendWaiting(later + 86_400_000);
  expect(issues.map((i) => i.title)).toEqual(['Bug: first']);
  expect(await reports.waiting()).toBe(0);
  expect((await reports.list()).problems).toMatchObject([{ kind: 'bug', text: 'first', issue: expect.stringMatching(/\/issues\/1$/) }]);
});

it('keeps reports until a repository is set up', async () => {
  await new Reports(db, null).add(bug('early'));
  await new Reports(db, github).sendWaiting();
  expect(issues.length).toBe(1);
});

it('does not flood the repository', async () => {
  const reports = new Reports(db, github);
  for (let i = 0; i < 45; i++) await reports.add(bug(`report ${i}`));
  await settled();
  expect(issues.length).toBe(40);
});
