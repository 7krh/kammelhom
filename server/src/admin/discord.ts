import { Router } from 'express';
import type { DiscordPost } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { config } from '../config.js';
import { updateMessage } from '../discord/news.js';
import { discordCaller } from '../discord/rest.js';
import { cleanText } from '../net/parse.js';
import type { Db } from '../store/db.js';
import { overLimit } from '../store/limits.js';
import { actorOf, isFresh, may } from './gate.js';
import type { AdminLog } from './log.js';

const HOUR_MS = 3_600_000;
const PER_HOUR = 5;
const MOST_LINES = 12;

function parsePost(body: unknown): DiscordPost | null {
  const part = (v: unknown) => {
    const { title, points } = (v ?? {}) as Record<string, unknown>;
    const lines = Array.isArray(points) && points.length <= MOST_LINES ? points.map((p) => cleanText(p, 300)).filter(Boolean) : [];
    const clean = cleanText(title, 100);
    // Discord takes 4096 characters for both languages together
    return clean && lines.length > 0 && lines.join('').length <= 1500 ? { title: clean, points: lines } : null;
  };
  const { ar, en } = (body ?? {}) as Record<string, unknown>;
  const [first, second] = [part(ar), part(en)];
  return first && second && { ar: first, en: second };
}

/** Posts in the updates room of the game's Discord server, looking like the notes about new versions. */
export function discordRoutes(db: Db, log: AdminLog): Router {
  const router = Router();
  const { discordBotToken: token, discordUpdatesChannel: channel } = config;
  router.use('/discord', may('settings'));

  router.get('/discord', (_req, res) => {
    res.json({ ok: true, canPost: Boolean(token && channel) });
  });

  router.post('/discord', handle(async (req, res) => {
    const post = parsePost(req.body);
    if (!post) return fail(res, 'INVALID');
    if (!token || !channel) return fail(res, 'NOT_CONFIGURED');
    if (!isFresh(req)) return fail(res, 'FRESH_SIGN_IN');
    const retryAt = await overLimit(db, 'discord-post', 'all', PER_HOUR, HOUR_MS);
    if (retryAt) return fail(res, 'LIMIT', retryAt);
    try {
      await discordCaller(token)('POST', `/channels/${channel}/messages`, updateMessage(post));
    } catch (err) {
      console.error('[discord] post not sent:', (err as Error).message);
      return fail(res, 'UNAVAILABLE');
    }
    await log.add(actorOf(req), { action: 'discord', text: post.ar.title });
    res.json({ ok: true });
  }));

  return router;
}
