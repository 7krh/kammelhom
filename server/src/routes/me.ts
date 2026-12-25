import { Router } from 'express';
import type { Me, SignInMethod } from '@kammelhom/engine';
import { config } from '../config.js';
import { isDeveloper } from '../auth/developers.js';
import { bearerOf, clearCookie, fail, handle, sessionOf } from '../auth/http.js';
import { DEV_STAFF_SIGN_IN } from '../admin/page.js';
import type { LiveSide } from '../live/liveSide.js';
import type { Leagues } from '../leagues/leagues.js';
import { cleanText } from '../net/parse.js';
import { isFineName } from '../net/words.js';
import { limitByAddress } from '../net/rateLimit.js';
import { isBanned, isMuted } from '../auth/sessions.js';
import { heldRole } from '../auth/staff.js';
import type { Accounts } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { ticketsOf } from '../support/tickets.js';

/** Deleting the account needs a sign-in this recent, so a forgotten open browser is not enough. */
const FRESH_MS = 15 * 60_000;

/** From the Activity it opens in a browser that may not be signed in, where /admin would show nothing. */
const adminPath = (method: 'discord' | 'google', inActivity: boolean): string =>
  !inActivity ? '/admin' : config.developersOnly ? DEV_STAFF_SIGN_IN : `/api/auth/${method}/start?staff=1`;

/** The player's own account: look, rename, download, delete. */
export function createMeRouter(
  db: Db,
  accounts: Accounts,
  leagues: Leagues,
  live: LiveSide,
  available: SignInMethod[]
): Router {
  const router = Router();
  router.use('/me', limitByAddress('me'));

  router.get('/me', handle(async (req, res) => {
    const session = sessionOf(req);
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const [profile, tickets] = await Promise.all([accounts.get(session.user.id), ticketsOf(db, session.user.id)]);
    if (!profile) return fail(res, 'SIGN_IN_REQUIRED');
    res.json({
      ok: true,
      id: profile.userId,
      name: profile.displayName,
      avatarUrl: profile.avatarUrl,
      guest: session.user.kind === 'guest',
      methods: profile.methods.map(({ method, label }) => ({ method, label })),
      available,
      stats: profile.stats,
      told: profile.told,
      unreadTickets: tickets.filter((t) => t.unread).length || undefined,
      adminUrl: session.staffMethod && config.publicUrl + adminPath(session.staffMethod, bearerOf(req) !== undefined),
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
