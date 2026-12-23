import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../src/config.js';
import { announceUpdates, updateMessage } from '../src/discord/news.js';
import type { CallDiscord } from '../src/discord/rest.js';
import { UPDATES, type UpdateNote } from '../src/discord/updates.js';
import { MemoryDb } from '../src/store/memoryDb.js';

const note = (id: string): UpdateNote => ({ id, ar: { title: id, points: ['نقطة'] }, en: { title: id, points: ['point'] } });
const [one, two, three, four] = ['1', '2', '3', '4'].map(note);

function fakeDiscord() {
  const posts: string[] = [];
  const discord = { posts, fail: '', call: (async (method, path, body) => {
    await new Promise((ok) => setTimeout(ok, 2));
    if (discord.fail) throw new Error(discord.fail);
    expect([method, path]).toEqual(['POST', '/channels/77/messages']);
    posts.push((body as { embeds: { title: string }[] }).embeds[0].title.replace(/\D/g, ''));
  }) as CallDiscord };
  return discord;
}

const { publicUrl } = config;
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  vi.restoreAllMocks();
  config.publicUrl = publicUrl;
});

it('posts only the newest note at first, then every new one once, oldest first, with several servers', async () => {
  const db = new MemoryDb();
  const { posts, call } = fakeDiscord();
  const start = (notes: UpdateNote[]) =>
    Promise.all([1, 2, 3].map(() => announceUpdates({ call, db, channelId: '77' }, notes)));
  await start([two, one]);
  expect(posts).toEqual(['2']);
  await start([two, one]);
  expect(posts).toEqual(['2']);
  await announceUpdates({ call, db, channelId: '77' }, [four, three, two, one]);
  expect(posts).toEqual(['2', '3', '4']);
  await start([two, one]); // an older version again
  expect(posts).toEqual(['2', '3', '4']);
});

it('tries again after a refusal, but not when the post may have arrived', async () => {
  for (const [fail, later] of [
    ['Discord answered 403 to POST /channels/77/messages', ['2']],
    ['Discord answered 502 to POST /channels/77/messages', []],
    ['The operation was aborted due to timeout', []],
  ] as const) {
    const db = new MemoryDb();
    const discord = fakeDiscord();
    const start = () => announceUpdates({ call: discord.call, db, channelId: '77' }, [two, one]);
    discord.fail = fail;
    await start();
    discord.fail = '';
    await start();
    expect(discord.posts, fail).toEqual(later);
  }
});

it('has notes that Discord accepts, newest first', () => {
  config.publicUrl = 'https://play.example';
  const days = UPDATES.map((n) => n.id.slice(0, 10));
  expect(days).toEqual([...days].sort().reverse());
  expect(new Set(UPDATES.map((n) => n.id)).size).toBe(UPDATES.length);
  for (const n of UPDATES) {
    expect(n.en.points.length).toBe(n.ar.points.length);
    expect(n.ar.points.length).toBeGreaterThanOrEqual(3);
    expect(n.ar.points.length).toBeLessThanOrEqual(6);
    const message = updateMessage(n) as { embeds: { title: string; description: string }[] };
    expect(message.embeds[0].title.length).toBeLessThanOrEqual(256);
    expect(message.embeds[0].description.length).toBeLessThanOrEqual(4096);
    expect(message).toMatchObject({
      embeds: [{ image: { url: 'https://play.example/assets/discord/update.png' } }],
      components: [{ components: [{ style: 5, url: 'https://play.example' }] }],
      allowed_mentions: { parse: [] },
    });
  }
});
