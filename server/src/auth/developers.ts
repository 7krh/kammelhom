import type { IncomingHttpHeaders } from 'node:http';
import type { RequestHandler } from 'express';
import { config } from '../config.js';
import type { Profile } from '../store/accounts.js';
import { bearerOf, fail, handle, readCookie } from './http.js';
import type { Session, Sessions } from './sessions.js';
import { heldRole } from './staff.js';

// --- On the real site ---

/** Whether this server is the real site of a dev site. */
export const hasDevSite = !config.developersOnly && Boolean(config.devSite);

const subjectOf = (profile: Profile, method: 'discord' | 'google') => profile.methods.find((m) => m.method === method)?.subject;

/** Who somebody is on the dev site: their Discord account, or without one their Google account. */
export function devIdentity(profile: Profile): { discordId: string } | { googleId: string } | null {
  const [discordId, googleId] = [subjectOf(profile, 'discord'), subjectOf(profile, 'google')];
  if (discordId) return { discordId };
  return googleId ? { googleId } : null;
}

/** Moderators have nothing to do there. */
export function isDeveloper(profile: Profile): boolean {
  const role = heldRole(profile);
  return hasDevSite && devIdentity(profile) !== null && role !== undefined && role !== 'moderator';
}

// --- On the dev site ---

/** What the API answers without a pass. */
const OPEN = /^\/(health|config|door\/(start|callback|pass)|admin\/page)$/;

/**
 * Keeps the dev site for the people who build the game. Only sessions that started with a pass from the
 * real site count. Pages and scripts are no secret: a page without a session just goes to fetch a pass.
 */
export function developersOnly(sessions: Sessions) {
  const mayEnter = (headers: IncomingHttpHeaders, session: Session | null): boolean =>
    // CloudFront sets this for the pipeline, and removes it from everyone else (gate.js)
    headers['x-dev-door'] === 'open' || session?.item.viaPass === true;

  /** Goes in front of everything under /api. */
  const api: RequestHandler = handle(async (req, res, next) => {
    if (OPEN.test(req.path)) return next();
    // The Activity sends its session to /api/session in the body
    const token = bearerOf(req) ?? readCookie(req.headers, 'session') ?? req.body?.session;
    if (mayEnter(req.headers, await sessions.verify(token))) return next();
    res.setHeader('Cache-Control', 'no-store');
    fail(res, 'NOT_ALLOWED');
  });

  const pages: RequestHandler = handle(async (req, res, next) => {
    const isPage = req.method === 'GET' && !/^\/(api|server|assets)\//i.test(req.path) && req.accepts(['json', 'html']) === 'html';
    // Discord opens pages with frame_id. No cookies there: the game brings its pass itself
    if (!isPage || req.query.frame_id !== undefined) return next();
    if (mayEnter(req.headers, await sessions.verify(readCookie(req.headers, 'session')))) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(`/api/door/start${req.originalUrl === '/' ? '' : `?to=${encodeURIComponent(req.originalUrl)}`}`);
  });

  return { api, pages, mayEnter };
}
