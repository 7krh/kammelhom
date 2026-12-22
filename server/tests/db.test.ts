import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { inSeconds, update, type Db, type Item } from '../src/store/db.js';
import { DynamoDb } from '../src/store/dynamoDb.js';
import { MemoryDb } from '../src/store/memoryDb.js';

interface Note extends Item {
  n?: number;
  text?: string;
}

/** What the rest of the server relies on. Every run uses keys of its own, so a shared table is fine. */
function contract(name: string, open: () => Db): void {
  describe(`Db (${name})`, () => {
    const db = open();
    const newPk = () => `TEST#${randomUUID()}`;
    const ttl = inSeconds(Date.now()) + 3600;
    const past = inSeconds(Date.now()) - 60;
    const note = (pk: string, sk = 'A', rest: Partial<Note> = {}): Note => ({ pk, sk, ttl, ...rest });

    it('gives back what was written, with a version that goes up', async () => {
      const pk = newPk();
      expect(await db.get({ pk, sk: 'A' })).toBeNull();
      expect(await db.write({ put: note(pk, 'A', { text: 'مرحبا', n: undefined }) })).toBe(true);
      expect(await db.get(note(pk))).toEqual({ pk, sk: 'A', ttl, text: 'مرحبا', v: 1 });
      await db.write({ put: note(pk) });
      expect((await db.get(note(pk)))!.v).toBe(2);
      await db.write({ remove: note(pk) });
      expect(await db.get(note(pk))).toBeNull();
    });

    it('keeps its conditions', async () => {
      const pk = newPk();
      expect(await db.write({ put: note(pk), expect: 1 })).toBe(false);
      expect(await db.write({ put: note(pk), expect: 'new' })).toBe(true);
      expect(await db.write({ put: note(pk), expect: 'new' })).toBe(false);
      expect(await db.write({ put: note(pk), expect: 1 })).toBe(true);
      expect(await db.write({ remove: note(pk), expect: 1 })).toBe(false);
      expect(await db.write({ remove: note(pk), expect: 2 })).toBe(true);
    });

    it('writes all or nothing', async () => {
      const pk = newPk();
      await db.write({ put: note(pk, 'A') });
      const both = [{ put: note(pk, 'B') }, { put: note(pk, 'C') }];
      expect(await db.write(...both, { check: note(pk, 'A'), expect: 'new' })).toBe(false);
      expect(await db.write(...both, { check: note(pk, 'A'), expect: 7 })).toBe(false);
      expect(await db.get(note(pk, 'B'))).toBeNull();
      expect(await db.write(...both, { check: note(pk, 'A'), expect: 1 }, { check: note(pk, 'Z'), expect: 'new' })).toBe(true);
      expect(await db.get(note(pk, 'C'))).not.toBeNull();
    });

    it('takes 100 items at once, but not more, and no item twice', async () => {
      const pk = newPk();
      const puts = Array.from({ length: 101 }, (_, i) => ({ put: note(pk, String(i)) }));
      await expect(db.write(...puts)).rejects.toThrow();
      await expect(db.write({ put: note(pk) }, { check: note(pk), expect: 'new' })).rejects.toThrow();
      expect((await db.query(pk)).items).toEqual([]);
      expect(await db.write(...puts.slice(1))).toBe(true);
    });

    it('treats expired items as gone', async () => {
      const pk = newPk();
      await db.write({ put: note(pk, 'A', { ttl: past }) }, { put: note(pk, 'B') });
      expect(await db.get(note(pk))).toBeNull();
      expect((await db.query(pk)).items.map((i) => i.sk)).toEqual(['B']);
      expect(await db.write({ put: note(pk), expect: 'new' })).toBe(true);
    });

    it('reads a group in order, by prefix and in pages', async () => {
      const pk = newPk();
      await db.write(...['N#3', 'N#1', 'M#1', 'N#2'].map((sk) => ({ put: note(pk, sk) })));
      expect((await db.query(pk)).items.map((i) => i.sk)).toEqual(['M#1', 'N#1', 'N#2', 'N#3']);

      for (const reverse of [false, true]) {
        const read: string[] = [];
        let after: string | undefined;
        do {
          const page = await db.query(pk, { prefix: 'N#', limit: 2, reverse, after });
          expect(page.items.length).toBeLessThanOrEqual(2);
          read.push(...page.items.map((i) => i.sk));
          after = page.next;
        } while (after);
        expect(read).toEqual(reverse ? ['N#3', 'N#2', 'N#1'] : ['N#1', 'N#2', 'N#3']);
      }
    });

    it('finds items in the index until they leave it', async () => {
      const [pk, gpk] = [newPk(), newPk()];
      const indexed = async () => (await db.queryIndex(gpk)).items.map((i) => i.sk);
      // The index can be a moment behind
      const becomes = async (sks: string[]) => {
        for (let i = 0; i < 30 && String(await indexed()) !== String(sks); i++) await new Promise((r) => setTimeout(r, 100));
        expect(await indexed()).toEqual(sks);
      };
      await db.write({ put: note(pk, 'A', { gpk, gsk: '2' }) }, { put: note(pk, 'B', { gpk, gsk: '1' }) }, { put: note(pk, 'C') });
      await becomes(['B', 'A']);
      await db.write({ put: note(pk, 'B') });
      await becomes(['A']);
    });

    it('lets one of many writers win, and `update` loses no change', async () => {
      const pk = newPk();
      const wins = await Promise.all(Array.from({ length: 6 }, () => db.write({ put: note(pk), expect: 'new' })));
      expect(wins.filter(Boolean).length).toBe(1);
      const add = () => update<Note>(db, { pk, sk: 'A' }, (c) => c && { ...c, n: (c.n ?? 0) + 1 });
      await Promise.all(Array.from({ length: 4 }, add));
      expect((await db.get<Note>(note(pk)))!.n).toBe(4);
    });
  });
}

contract('memory', () => new MemoryDb());
const table = process.env.TEST_TABLE_NAME;
if (table) contract('DynamoDB', () => new DynamoDb(table));
