import { Router, type Request, type Response } from 'express';
import type { SignInMethod } from '@kammelhom/engine';
import { isSame } from '../auth/crypto.js';
import { EmailCodes, parseEmail } from '../auth/emailCodes.js';
import {
  bearerOf,
  clearCookie,
  fail,
  handle,
  readCookie,
  sessionOf,
  setCookie,
  setSessionCookie,
} from '../auth/http.js';
import type { LiveSessions } from '../auth/liveSessions.js';
import { authorizeUrl, identityFrom, isAvailable, newFlow, type Flow } from '../auth/providers.js';
import type { Session, Sessions } from '../auth/sessions.js';
import { config } from '../config.js';
import type { Mailer } from '../mail/mailer.js';
import { linkedMail } from '../mail/templates.js';
import { limitByAddress } from '../net/rateLimit.js';
import type { Accounts, Identity } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { wantsDev } from './dev.js';

const FLOW_COOKIE = 'signin';
const FLOW_MS = 10 * 60_000;

export interface AuthParts {
  db: Db;
  accounts: Accounts;
  sessions: Sessions;
  live: LiveSessions;
  /** Null when this server sends no mail. */
  mailer: Mailer | null;
}

/** None on dev once it has a real site: people sign in, and link their methods, there. */
export const availableMethods = (mailer: Mailer | null): SignInMethod[] => {
  if (config.developersOnly && config.realSite) return [];
  const oauth = (['discord', 'google'] as const).filter((m) => isAvailable[m]);
  return mailer && !config.discordOnly ? [...oauth, 'email'] : oauth;
};

/** Signing in and out, and the ways to do it. */
export function createAuthRouter({ db, accounts, sessions, live, mailer }: AuthParts): Router {
  const router = Router();
  const limit = limitByAddress();
  const codes = mailer && new EmailCodes(db, mailer);

  /** Signs this browser in. The session it had ends, so nobody who knew its token comes along. */
  async function signIn(res: Response, identity: Identity, before: Session | undefined): Promise<void> {
    const guestId = before?.user.kind === 'guest' ? before.user.id : undefined;
    const userId = await accounts.signIn(identity, guestId);
    await replaceSession(res, userId, identity.method, before);
  }

  async function replaceSession(res: Response, userId: string, method: SignInMethod, before?: Session): Promise<void> {
    setSessionCookie(res, await sessions.start(userId, method));
    if (before) await sessions.end(before);
    await live.changed(userId);
  }

  /** Adds a method to the account of this session. */
  async function link(res: Response, identity: Identity, session: Session) {
    const { id, kind } = session.user;
    const result = await accounts.link(id, identity);
    if (result !== 'linked') return result;
    if (kind === 'guest') await replaceSession(res, id, identity.method, session);
    const email = (await accounts.get(id))?.methods.find((m) => m.method === 'email')?.subject;
    if (mailer && email && identity.method !== 'email' && kind === 'member') {
      mailer.send({ to: email, ...linkedMail(identity.method) }).catch((err: Error) => console.error('[mail]', err.message));
    }
    return result;
  }

  // --- Discord and Google on the website ---

  const isProvider = (v: unknown): v is Flow['method'] => v === 'discord' || v === 'google';

  router.get('/auth/:method/start', limit, handle(async (req, res) => {
    const { method } = req.params;
    const session = sessionOf(req);
    const isLink = req.query.link === '1';
    if (!isProvider(method) || !isAvailable[method] || (isLink && !session)) return res.redirect('/?signin=failed');
    const flow = newFlow(method, isLink ? session!.user.id : undefined);
    setCookie(res, FLOW_COOKIE, Buffer.from(JSON.stringify(flow)).toString('base64url'), FLOW_MS);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(authorizeUrl(flow));
  }));

  router.get('/auth/:method/callback', limit, async (req, res) => {
    const flow = readFlow(req);
    clearCookie(res, FLOW_COOKIE);
    res.setHeader('Cache-Control', 'no-store');
    const { code, state } = req.query;
    const isOurs = flow?.method === req.params.method && typeof state === 'string' && isSame(state, flow.state);
    if (!isOurs || typeof code !== 'string') return res.redirect('/?signin=failed');
    try {
      const session = sessionOf(req);
      // Someone else signed in here in the meantime
      if (flow.linkTo && flow.linkTo !== session?.user.id) return res.redirect('/?signin=failed');
      const identity = await identityFrom(flow, code);
      if (flow.linkTo) {
        const result = await link(res, identity, session!);
        if (result === 'linked' && wantsDev(req)) return res.redirect('/api/dev/enter');
        return res.redirect(`/?signin=${result === 'INVALID' ? 'failed' : result}`);
      }
      await signIn(res, identity, session);
      res.redirect(wantsDev(req) ? '/api/dev/enter' : '/?signin=ok');
    } catch (err) {
      console.error(`[${flow.method}] sign-in failed:`, (err as Error).message);
      res.redirect('/?signin=failed');
    }
  });

  function readFlow(req: Request): Flow | null {
    try {
      const flow = JSON.parse(Buffer.from(readCookie(req.headers, FLOW_COOKIE) ?? '', 'base64url').toString('utf8')) as Flow;
      return typeof flow.state === 'string' ? flow : null;
    } catch {
      return null;
    }
  }

  // --- Email codes ---

  router.post('/auth/email/start', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!codes || config.discordOnly) return fail(res, 'NOT_CONFIGURED');
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const email = parseEmail(req.body?.email);
    if (!email) return fail(res, 'INVALID');
    // Never says whether an account with this address exists
    const retryAt = await codes.send(session.user.id, email, req.ip ?? '', req.body.lang === 'en' ? 'en' : 'ar');
    if (retryAt) return fail(res, 'LIMIT', retryAt);
    res.json({ ok: true });
  }));

  router.post('/auth/email/verify', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!codes || config.discordOnly) return fail(res, 'NOT_CONFIGURED');
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const isLink = req.body?.link === true;
    // A new session needs a cookie, which the Activity does not have. It can only add to its account.
    if (bearerOf(req) && !(isLink && session.user.kind === 'member')) return fail(res, 'NOT_ALLOWED');
    const email = parseEmail(req.body?.email);
    if (!email) return fail(res, 'INVALID');
    if (!(await codes.isRight(session.user.id, email, req.body.code))) return fail(res, 'WRONG_CODE');
    const identity: Identity = { method: 'email', subject: email, label: email };
    if (isLink) {
      const result = await link(res, identity, session);
      if (result !== 'linked') return fail(res, result);
    } else await signIn(res, identity, session);
    res.json({ ok: true });
  }));

  // --- Signing out ---

  router.post('/auth/unlink', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const { method } = (req.body ?? {}) as { method?: SignInMethod };
    if (method !== 'discord' && method !== 'google' && method !== 'email') return fail(res, 'INVALID');
    const result = await accounts.unlink(session.user.id, method);
    if (result !== 'unlinked') return fail(res, result);
    await live.changed(session.user.id);
    res.json({ ok: true });
  }));

  router.post('/auth/logout', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    clearCookie(res, 'session');
    if (session) {
      await sessions.end(session);
      await live.changed(session.user.id, session.startedAt);
    }
    res.json({ ok: true });
  }));

  router.post('/auth/logout-all', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    await accounts.signOutEverywhere(session.user.id);
    clearCookie(res, 'session');
    await live.changed(session.user.id);
    res.json({ ok: true });
  }));

  return router;
}
