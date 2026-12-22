import type { IncomingHttpHeaders } from 'node:http';
import type { RequestHandler } from 'express';
import { config } from '../config.js';
import type { Accounts } from '../store/accounts.js';
import { bearerOf, fail, handle, readCookie } from './http.js';
import type { Sessions } from './sessions.js';

/** What strangers may open: the health check, signing in with Discord, and art and scripts, which are public. */
const OPEN = /^\/(api\/health|api\/auth\/discord\/(start|callback)|assets\/.*)$/;

const page = (text: string) =>
  `<!doctype html><meta name="viewport" content="width=device-width"><title>Kammelhom dev</title><body style="display:grid;place-items:center;min-height:90vh;font:20px sans-serif;background:#dcc9a3;color:#3a2f27"><p>${text}</p>`;

/**
 * Keeps the dev site for the people who build the game. Without a session they are sent to Discord to sign in,
 * and anyone who is not on the list goes on to the real site.
 */
export function developersOnly(sessions: Sessions, accounts: Accounts) {
  async function visitor(headers: IncomingHttpHeaders, token: unknown): Promise<'developer' | 'other' | 'unknown'> {
    // CloudFront sets this for the pipeline and the Discord Activity, and removes it from everyone else (gate.js)
    if (headers['x-dev-door'] === 'open') return 'developer';
    const session = token ? await sessions.verify(token) : null;
    if (session?.user.kind !== 'member') return 'unknown';
    const discordId = (await accounts.get(session.user.id))?.methods.find((m) => m.method === 'discord')?.subject;
    return discordId !== undefined && config.developerIds.has(discordId) ? 'developer' : 'other';
  }

  const http: RequestHandler = handle(async (req, res, next) => {
    if (OPEN.test(req.path)) return next();
    const who = await visitor(req.headers, bearerOf(req) ?? readCookie(req.headers, 'session'));
    if (who === 'developer') return next();
    res.setHeader('Cache-Control', 'no-store');
    const isPage = req.method === 'GET' && !/^\/api/i.test(req.path) && req.accepts(['json', 'html']) === 'html';
    if (!isPage) return fail(res, 'NOT_ALLOWED');
    if (who === 'other') {
      if (config.realSite) return res.redirect(config.realSite);
      return void res.status(403).send(page('Developers only'));
    }
    // Not straight back to Discord after a failure: that could go round in circles
    if (req.query.signin !== undefined) {
      return void res.status(403).send(page('Sign-in failed. <a href="/api/auth/discord/start">Try again</a>'));
    }
    res.redirect('/api/auth/discord/start');
  });

  return { http, mayConnect: async (headers: IncomingHttpHeaders, token: unknown) => (await visitor(headers, token)) === 'developer' };
}
