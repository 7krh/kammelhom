import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Leagues } from '../src/leagues/leagues.js';
import {
  Accounts,
  identityKey,
  importOldAccounts,
  profileKey,
  seen,
  userPk,
  type Identity,
} from '../src/store/accounts.js';
import type { Db, Item } from '../src/store/db.js';
import { MemoryDb } from '../src/store/memoryDb.js';

const accountsOf = (db: Db) => new Accounts(db, new Leagues(db));

let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kammelhom-'))));
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true });
});

it('saves accounts and reads them back', async () => {
  const file = path.join(dir, 'db.json');
  const db = new MemoryDb(file);
  const accounts = accountsOf(db);
  await accounts.createGuest('u1');
  await accounts.sync('u1', 'سعد');
  await Promise.all([accounts.recordCasual('u1', true), accounts.recordCasual('u1', false)]);
  await accounts.updatePreferences('u1', { sfxEnabled: false, voiceActor: 'nobody' as never });
  db.flush();
  expect(await accountsOf(new MemoryDb(file)).get('u1')).toMatchObject({
    displayName: 'سعد',
    stats: { played: 2, wins: 1, losses: 1 },
    preferences: { sfxEnabled: false, voiceActor: 'voice-1' },
  });
});

it('gives a player whose voice is no longer in the game the first one', async () => {
  const accounts = accountsOf(new MemoryDb());
  await accounts.createGuest('u1');
  const saved = (await accounts.get('u1'))!;
  const old = { ...saved, preferences: { ...saved.preferences, voiceActor: 'gone' as never, sfxEnabled: false } };
  expect(seen(old).preferences).toMatchObject({ voiceActor: 'voice-1', sfxEnabled: false });
});

it('imports the old accounts file once and keeps it', async () => {
  const file = path.join(dir, 'accounts.json');
  const discordId = '123456789012345678';
  const old = (userId: string) => ({ userId, displayName: userId, stats: { played: 3, wins: 2, losses: 1 } });
  fs.writeFileSync(file, JSON.stringify({ g1: old('g1'), [discordId]: old(discordId) }));
  const db = new MemoryDb();
  const accounts = accountsOf(db);
  await importOldAccounts(db, file);
  expect(await accounts.get('g1')).toMatchObject({ methods: [], stats: { played: 3 } });
  expect(await db.get(identityKey({ method: 'discord', subject: discordId }))).toMatchObject({ userId: discordId });

  await accounts.recordCasual('g1', true);
  await importOldAccounts(db, file);
  expect((await accounts.get('g1'))!.stats.played).toBe(4);
  expect(fs.existsSync(file)).toBe(true);
});

it('starts without the accounts of a damaged file, and leaves it alone', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const file = path.join(dir, 'accounts.json');
  fs.writeFileSync(file, '{"u1": {"userId":');
  await importOldAccounts(new MemoryDb(), file);
  expect(fs.readFileSync(file, 'utf8')).toBe('{"u1": {"userId":');
});

const discord = (subject: string, name = 'من ديسكورد'): Identity => ({ method: 'discord', subject, label: name, name });
const google = (subject: string): Identity => ({ method: 'google', subject, label: 'G', name: 'G' });
const email = (address: string): Identity => ({ method: 'email', subject: address, label: address });

function setup() {
  const db = new MemoryDb();
  const accounts = accountsOf(db);
  const ownerOf = async (identity: Identity) => (await db.get<Item & { userId: string }>(identityKey(identity)))?.userId;
  return { db, accounts, ownerOf };
}

it('turns a guest into a member with the same id, settings and results', async () => {
  const { accounts } = setup();
  const guest = await accounts.createGuest();
  await accounts.recordCasual(guest, true);
  await accounts.updatePreferences(guest, { sfxEnabled: false });
  expect((await accounts.get(guest))!.ttl).toBeGreaterThan(0);

  expect(await accounts.signIn(discord('1'), guest)).toBe(guest);
  const member = (await accounts.get(guest))!;
  expect(member).toMatchObject({ displayName: 'من ديسكورد', stats: { wins: 1 }, preferences: { sfxEnabled: false } });
  expect(member.ttl).toBeUndefined();

  // Later, another guest signs in to the same account and brings nothing along
  const other = await accounts.createGuest();
  await accounts.recordCasual(other, true);
  expect(await accounts.signIn(discord('1', 'اسم جديد'), other)).toBe(guest);
  expect(await accounts.get(guest)).toMatchObject({ displayName: 'اسم جديد', stats: { played: 1 } });
});

it('keeps a name the player picked', async () => {
  const { accounts } = setup();
  const id = await accounts.signIn(discord('1'));
  await accounts.rename(id, 'أبو فهد');
  await accounts.signIn(discord('1', 'x'));
  await accounts.sync(id, 'y');
  expect((await accounts.get(id))!.displayName).toBe('أبو فهد');
});

it('makes one account when the same new player signs in many times at once', async () => {
  const { accounts, ownerOf } = setup();
  const ids = await Promise.all(Array.from({ length: 8 }, () => accounts.signIn(google('g'))));
  expect(new Set(ids)).toEqual(new Set([await ownerOf(google('g'))]));
});

it('gives an identity to only one of two accounts that link it at once', async () => {
  const { accounts, ownerOf } = setup();
  const [a, b] = [await accounts.signIn(discord('1')), await accounts.signIn(discord('2'))];
  await Promise.all([a, b].map((id) => accounts.recordCasual(id, true)));
  const results = await Promise.all([a, b].map((id) => accounts.link(id, email('x@y.sa'))));
  expect(results.sort()).toEqual(['USED_BY_OTHER', 'linked']);
  const owner = (await ownerOf(email('x@y.sa')))!;
  for (const id of [a, b]) {
    expect((await accounts.get(id))!.methods.some((m) => m.method === 'email')).toBe(id === owner);
  }
});

it('moves an identity only from an account that was never used', async () => {
  const { db, accounts, ownerOf } = setup();
  const me = await accounts.signIn(discord('1'));
  const empty = await accounts.signIn(google('empty'));
  expect(await accounts.link(me, google('empty'))).toBe('linked');
  expect(await accounts.get(empty)).toBeNull();
  expect(await ownerOf(google('empty'))).toBe(me);

  const league = {
    name: 'دوري',
    startsAt: Date.now(),
    endsAt: Date.now() + 5 * 86_400_000,
    maxMembers: 8,
    rules: { ruleMode: 'qayd', turnTimeoutSec: 15, targetScore: 152 },
    points: { win: 3, loss: 0, kabootBonus: 1 },
  };
  const uses: ((id: string) => Promise<unknown>)[] = [
    (id) => accounts.recordCasual(id, false),
    (id) => db.write({ put: { pk: userPk(id), sk: 'RATING#0001' } }),
    async (id) => expect(await new Leagues(db).create({ id, name: 'x' }, league)).toMatchObject({ ok: true }),
  ];
  for (const [i, use] of uses.entries()) {
    const other = await accounts.signIn(email(`${i}@y.sa`));
    await use(other);
    expect(await accounts.link(me, email(`${i}@y.sa`))).toBe('USED_BY_OTHER');
    expect(await ownerOf(email(`${i}@y.sa`))).toBe(other);
  }
  expect((await accounts.get(me))!.methods.map((m) => m.method)).toEqual(['discord', 'google']);
});

it('refuses a sign-in with a password that was changed in the meantime', async () => {
  const { db, accounts } = setup();
  const name: Identity = { method: 'password', subject: 'saad', label: 'Saad' };
  const made = await accounts.register(name, { password: 'old', recovery: 'r' });
  const item = (await accounts.passwordOf('saad'))!;
  const results = await Promise.all([accounts.usePassword(item), accounts.usePassword(item, { password: 'new' })]);
  const { signedOutAt } = (await accounts.get((made as { userId: string }).userId))!;
  expect(results[1]).toBeGreaterThan(signedOutAt!);
  if (results[0]) expect(results[0]).toBeLessThanOrEqual(signedOutAt!);
  expect(await accounts.usePassword(item)).toBeNull();

  await accounts.requestDeletion(item.userId);
  await accounts.removeDue(Date.now() + 7 * 86_400_000 + 1000);
  expect(JSON.stringify([...(db as unknown as { items: Map<string, Item> }).items.values()])).toBe('[]');
});

it('never removes the last way to sign in, not even two at once', async () => {
  const { accounts, ownerOf } = setup();
  const id = await accounts.signIn(discord('1'));
  await accounts.link(id, google('g'));
  const results = await Promise.all([accounts.unlink(id, 'discord'), accounts.unlink(id, 'google')]);
  expect(results.sort()).toEqual(['LAST_METHOD', 'unlinked']);
  const [left] = (await accounts.get(id))!.methods;
  expect(await ownerOf(left)).toBe(id);
});

it('deletes an account after a week, unless the player signs in again', async () => {
  const { db, accounts, ownerOf } = setup();
  const [stays, goes] = [await accounts.signIn(discord('1')), await accounts.signIn(discord('2', 'سر'))];
  await accounts.link(goes, email('secret@y.sa'));
  await db.write({ put: { pk: userPk(goes), sk: 'RATING#0001', points: 5 } as Item });
  await Promise.all([accounts.requestDeletion(stays), accounts.requestDeletion(goes)]);

  await accounts.removeDue();
  expect((await accounts.get(goes))!.displayName).toBe('سر');
  expect(await accounts.signIn(discord('1'))).toBe(stays);
  await accounts.removeDue(Date.now() + 7 * 86_400_000 + 1000);

  expect((await accounts.get(stays))!.deleteAt).toBeUndefined();
  const everything = JSON.stringify([...(db as unknown as { items: Map<string, Item> }).items.values()]);
  expect(everything).toContain('RATING#0001');
  for (const secret of ['سر', 'secret@y.sa', '#discord#2']) expect(everything).not.toContain(secret);
  expect(await db.get(profileKey(goes))).toMatchObject({ methods: [], deleteAt: 0 });
  expect(await ownerOf(discord('2'))).toBeUndefined();
  expect(await accounts.signIn(discord('2'))).not.toBe(goes);
});
