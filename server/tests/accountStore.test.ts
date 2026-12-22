import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountStore } from '../src/store/accountStore.js';

let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kammelhom-'))));
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true });
});

it('saves accounts and reads them back', () => {
  const store = new AccountStore(dir);
  store.syncAccount({ userId: 'u1', displayName: 'سعد' });
  store.recordMatchResult('u1', true);
  store.flush();
  expect(new AccountStore(dir).getAccount('u1')).toMatchObject({ displayName: 'سعد', stats: { played: 1, wins: 1 } });
});

it('keeps a damaged file instead of overwriting it', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fs.writeFileSync(path.join(dir, 'accounts.json'), '{"u1": {"userId":');
  const store = new AccountStore(dir);
  store.syncAccount({ userId: 'u2', displayName: 'x' });
  store.flush();
  const kept = fs.readdirSync(dir).find((f) => f.includes('.corrupt-'));
  expect(fs.readFileSync(path.join(dir, kept!), 'utf8')).toBe('{"u1": {"userId":');
});
