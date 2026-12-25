import { Router } from 'express';
import type { SiteConfig } from '@kammelhom/engine';
import { fail, handle, readCookie, setSessionCookie } from '../auth/http.js';
import { guestOfOldToken } from '../auth/oldTokens.js';
import { discordIdentity } from '../auth/providers.js';
import type { Sessions } from '../auth/sessions.js';
import { config } from '../config.js';
import type { LiveSide } from '../live/liveSide.js';
import { addressOf } from '../net/address.js';
import { createLimit, limitByAddress } from '../net/rateLimit.js';
import type { Accounts } from '../store/accounts.js';

/** What the game asks before it knows who is playing. */
export function createSessionRouter(accounts: Accounts, sessions: Sessions, live: LiveSide): Router {
  const router = Router();
  const limit = limitByAddress('session');
  // Fewer than the tables of a server, even over the minutes an empty table waits. Discord players can share an address
  const newGuests = createLimit('guests', 120, 0.5);

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'kammelhom-server',
      discordConfigured: Boolean(config.discordClientId && config.discordClientSecret),
    });
  });

  /** Public runtime config for the client (the Client ID is public; the secret stays here). */
  router.get('/config', (_req, res) => {
    res.json({
      discordClientId: config.discordClientId || null,
      discordOnly: config.discordOnly,
      site: config.developersOnly ? 'dev' : 'real',
      realSite: (config.developersOnly && config.realSite) || undefined,
      sourceUrl: config.sourceUrl || undefined,
    } satisfies SiteConfig);
  });

  /** Whether online play is up. Pages that cannot reach the game server ask this. */
  router.get('/live', limit, handle(async (_req, res) => {
    const { offline, people, tables } = await live.now();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, offline, people, tables });
  }));

  /**
   * Every page load asks this first: goes on with the session of this browser, or starts a new guest.
   * The website gets a cookie. The Discord Activity (`client: 'activity'`) gets the token itself, but only
   * of a session it already had or a new one: a script on the website cannot read its cookie this way.
   */
  router.post('/session', limit, handle(async (req, res) => {
    const { client, session: sent } = (req.body ?? {}) as { client?: unknown; session?: unknown };
    const isActivity = client === 'activity';
    const current = await sessions.verify(isActivity ? sent : readCookie(req.headers, 'session'));
    if (current && (current.user.kind === 'member' || !config.discordOnly)) {
      if (isActivity) return void res.json({ ok: true, session: sent });
      const renewed = await sessions.renew(current);
      if (renewed) setSessionCookie(res, renewed);
      return void res.json({ ok: true });
    }
    if (config.discordOnly) return fail(res, 'SIGN_IN_REQUIRED');

    if (!(await newGuests(addressOf(req)))) return void res.status(429).json({ ok: false, code: 'LIMIT' });
    const token = await sessions.start((await oldGuest(sent)) ?? (await accounts.createGuest()));
    if (isActivity) return void res.json({ ok: true, session: token });
    setSessionCookie(res, token);
    res.json({ ok: true });
  }));

  /** A guest with a token from before. Once they have signed in, it no longer opens the account. */
  async function oldGuest(token: unknown): Promise<string | null> {
    const userId = guestOfOldToken(token);
    if (!userId) return null;
    const profile = await accounts.get(userId);
    if (profile) return profile.methods.length === 0 && profile.deleteAt === undefined ? userId : null;
    return accounts.createGuest(userId);
  }

  /** Discord Activity sign-in. Called via `/.proxy/api/token` inside Discord. */
  router.post('/token', limit, async (req, res) => {
    const code = (req.body as { code?: unknown } | undefined)?.code;
    if (typeof code !== 'string' || !code) return fail(res, 'INVALID');
    if (!config.discordClientId || !config.discordClientSecret) return fail(res, 'NOT_CONFIGURED');
    try {
      const { identity, accessToken } = await discordIdentity({ code });
      const session = await sessions.start(await accounts.signIn(identity), 'discord');
      // Discord's own SDK needs the access token in the browser to finish signing in.
      res.json({ ok: true, access_token: accessToken, session });
    } catch (err) {
      console.error('[discord] sign-in failed:', err);
      fail(res, 'UNAVAILABLE');
    }
  });

  return router;
}
