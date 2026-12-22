import { Router } from 'express';
import type { Sessions } from '../auth/sessions.js';
import { config } from '../config.js';
import { limitByAddress } from '../net/rateLimit.js';

interface DiscordUser {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

export function createAuthRouter(sessions: Sessions): Router {
  const router = Router();
  const limit = limitByAddress();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'kammelhom-server',
      discordConfigured: Boolean(config.discordClientId && config.discordClientSecret),
    });
  });

  /** Public runtime config for the client (the Client ID is public; the secret stays here). */
  router.get('/config', (_req, res) => {
    res.json({ discordClientId: config.discordClientId || null, discordOnly: config.discordOnly });
  });

  /** Guest sign-in: renews a valid session, otherwise starts a new guest. */
  router.post('/session', limit, (req, res) => {
    const known = sessions.verify((req.body as { session?: unknown } | undefined)?.session);
    if (!known && config.discordOnly) {
      res.status(403).json({ error: 'Sign in with Discord to play' });
      return;
    }
    res.json({ session: sessions.issue(known ?? sessions.newGuest()) });
  });

  /**
   * Discord sign-in. The server swaps the code for an access token and asks Discord who the player
   * is, so nobody can claim someone else's account. Called via `/.proxy/api/token` inside Discord.
   */
  router.post('/token', limit, async (req, res) => {
    const code = (req.body as { code?: unknown } | undefined)?.code;
    if (typeof code !== 'string' || !code) {
      res.status(400).json({ error: 'Missing authorization code' });
      return;
    }
    if (!config.discordClientId || !config.discordClientSecret) {
      res.status(503).json({ error: 'Discord credentials are not configured on the server yet' });
      return;
    }

    try {
      const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: config.discordClientId,
          client_secret: config.discordClientSecret,
          grant_type: 'authorization_code',
          code,
        }),
      });
      if (!tokenRes.ok) throw new Error(`token exchange: HTTP ${tokenRes.status}`);
      const { access_token } = (await tokenRes.json()) as { access_token: string };

      const userRes = await fetch('https://discord.com/api/users/@me', {
        headers: { Authorization: `Bearer ${access_token}` },
      });
      if (!userRes.ok) throw new Error(`user lookup: HTTP ${userRes.status}`);
      const user = (await userRes.json()) as DiscordUser;

      const session = sessions.issue({
        id: user.id,
        kind: 'discord',
        name: (user.global_name || user.username).slice(0, 32),
        avatarUrl: user.avatar
          ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
          : undefined,
      });
      // Discord's own SDK needs the access token in the browser to finish signing in.
      res.json({ access_token, session });
    } catch (err) {
      console.error('[discord] sign-in failed:', err);
      res.status(502).json({ error: 'Discord sign-in failed' });
    }
  });

  return router;
}
