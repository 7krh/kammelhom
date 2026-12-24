import { Router } from 'express';
import type { Me, SignInMethod } from '@kammelhom/engine';
import { config } from '../config.js';
import { isDeveloper } from '../auth/developers.js';
import { clearCookie, fail, handle, sessionOf } from '../auth/http.js';
import type { LiveSessions } from '../auth/liveSessions.js';
import type { Leagues } from '../leagues/leagues.js';
import { cleanText } from '../net/parse.js';
import { isFineName } from '../net/words.js';
import { limitByAddress } from '../net/rateLimit.js';
import { isBanned, isMuted } from '../auth/sessions.js';
import { heldRole } from '../auth/staff.js';
import type { Accounts } from '../store/accounts.js';

/** Deleting the account needs a sign-in this recent, so a forgotten open browser is not enough. */
const FRESH_MS = 15 * 60_000;

/** The player's own account: look, rename, download, delete. */
export function createMeRouter(
  accounts: Accounts,
  leagues: Leagues,
  live: LiveSessions,
  available: SignInMethod[]
): Router {
  const router = Router();
  router.use('/me', limitByAddress());

  router.get('/me', handle(async (req, res) => {
    const user = sessionOf(req)?.user;
    const profile = user && (await accounts.get(user.id));
    if (!profile) return fail(res, 'SIGN_IN_REQUIRED');
    res.json({
      ok: true,
      id: profile.userId,
      name: profile.displayName,
      avatarUrl: profile.avatarUrl,
      guest: user.kind === 'guest',
      methods: profile.methods.map(({ method, label }) => ({ method, label })),
      available,
      stats: profile.stats,
      told: profile.told,
      adminUrl: heldRole(profile) && `${config.publicUrl}/admin`,
      canOpenDev: isDeveloper(profile) || undefined,
    } satisfies Me & { ok: true });
  }));

  router.patch('/me', handle(async (req, res) => {
    const user = sessionOf(req)?.user;
    if (!user) return fail(res, 'SIGN_IN_REQUIRED');
    const name = cleanText(req.body?.name, 24);
    if (!name) return fail(res, 'INVALID');
    const profile = await accounts.get(user.id);
    if (!isFineName(name) && !(profile && heldRole(profile) === 'owner')) return fail(res, 'BAD_NAME');
    if (isMuted(user) || isBanned(user)) return fail(res, 'BANNED', Math.max(user.mutedUntil ?? 0, user.bannedUntil ?? 0));
    await accounts.rename(user.id, name);
    await live.changed(user.id);
    res.json({ ok: true });
  }));

  router.post('/me/told', handle(async (req, res) => {
    const user = sessionOf(req)?.user;
    if (!user) return fail(res, 'SIGN_IN_REQUIRED');
    await accounts.closeMessage(user.id, String(req.body?.id));
    res.json({ ok: true });
  }));

  router.get('/me/export', handle(async (req, res) => {
    const user = sessionOf(req)?.user;
    if (!user) return fail(res, 'SIGN_IN_REQUIRED');
    const [items, mine] = await Promise.all([accounts.export(user.id), leagues.list(user.id)]);
    res.setHeader('Content-Disposition', 'attachment; filename="kammelhom-account.json"');
    res.json({ ok: true, exportedAt: new Date().toISOString(), account: items, seasons: mine.leagues });
  }));

  router.delete('/me', handle(async (req, res) => {
    const session = sessionOf(req);
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const { id, kind } = session.user;
    if (kind === 'member' && Date.now() - session.startedAt > FRESH_MS) return fail(res, 'SIGN_IN_REQUIRED');
    await accounts.requestDeletion(id);
    clearCookie(res, 'session');
    await live.changed(id);
    res.json({ ok: true });
  }));

  return router;
}
