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
import type { LiveSide } from '../live/liveSide.js';
import { knownMark, Passwords, type Asker, type SignedIn } from '../auth/passwords.js';
import { authorizeUrl, identityFrom, isAvailable, newFlow, type Flow } from '../auth/providers.js';
import type { Session, Sessions } from '../auth/sessions.js';
import { loginOf, type StaffSignIn } from '../auth/staff.js';
import { config } from '../config.js';
import type { Mailer } from '../mail/mailer.js';
import { noticeMail, type Notice } from '../mail/templates.js';
import { inBackground } from '../net/background.js';
import { addressOf } from '../net/address.js';
import { limitByAddress } from '../net/rateLimit.js';
import type { Accounts, Identity } from '../store/accounts.js';
import type { Db } from '../store/db.js';
import { wantsDev } from './dev.js';

const FLOW_COOKIE = 'signin';
const FLOW_MS = 10 * 60_000;
const KNOWN_COOKIE = 'known';
const KNOWN_MS = 365 * 86_400_000;
/** Another email needs a sign-in this recent: whoever has it can set a new password. */
const FRESH_MS = 15 * 60_000;

export interface AuthParts {
  db: Db;
  accounts: Accounts;
  sessions: Sessions;
  live: LiveSide;
  /** Null when this server sends no mail. */
  mailer: Mailer | null;
}

/** None on dev once it has a real site: people sign in, and link their methods, there. */
export const availableMethods = (mailer: Mailer | null): SignInMethod[] => {
  if (config.developersOnly && config.realSite) return [];
  const oauth = (['discord', 'google'] as const).filter((m) => isAvailable[m]);
  if (config.discordOnly) return oauth;
  return [...oauth, ...(mailer ? (['email'] as const) : []), 'password'];
};

/** Signing in and out, and the ways to do it. */
export function createAuthRouter({ db, accounts, sessions, live, mailer }: AuthParts): Router {
  const router = Router();
  const limit = limitByAddress('auth');
  const codes = mailer && new EmailCodes(db, mailer);
  const passwords = availableMethods(mailer).includes('password') ? new Passwords(db, accounts, codes) : null;

  /** Signs this browser in. The session it had ends, so nobody who knew its token comes along. */
  async function signIn(res: Response, identity: Identity, before: Session | undefined, staff?: StaffSignIn): Promise<void> {
    const guestId = before?.user.kind === 'guest' ? before.user.id : undefined;
    const userId = await accounts.signIn(identity, guestId);
    await replaceSession(res, userId, identity.method, before, undefined, staff);
  }

  async function replaceSession(
    res: Response, userId: string, method: SignInMethod, before?: Session, startedAt?: number, staff?: StaffSignIn
  ): Promise<void> {
    setSessionCookie(res, await sessions.start(userId, method, undefined, startedAt, staff));
    if (before) await sessions.end(before);
    await live.changed(userId);
  }

  /** Adds a method to the account of this session. */
  async function link(res: Response, identity: Identity, session: Session) {
    const { id, kind } = session.user;
    const result = await accounts.link(id, identity);
    if (result !== 'linked') return result;
    if (kind === 'guest') await replaceSession(res, id, identity.method, session);
    else if (identity.method !== 'email') await tellByMail(id, { added: identity.method });
    return result;
  }

  const emailOf = async (userId: string) => (await accounts.get(userId))?.methods.find((m) => m.method === 'email')?.subject;

  /** Tells the owner what happened to their account. `to`: an address it had until now. */
  async function tellByMail(userId: string, notice: Notice, to?: string): Promise<void> {
    const email = to ?? (mailer && (await emailOf(userId)));
    if (mailer && email) inBackground(mailer.send({ to: email, ...noticeMail(notice) }), 'mail');
  }

  // --- Discord and Google on the website ---

  const isProvider = (v: unknown): v is Flow['method'] => v === 'discord' || v === 'google';

  router.get('/auth/:method/start', limit, handle(async (req, res) => {
    const { method } = req.params;
    const session = sessionOf(req);
    const isLink = req.query.link === '1';
    const staff = !isLink && req.query.staff === '1' ? true : undefined;
    if (!isProvider(method) || !isAvailable[method] || (isLink && !session)) return res.redirect('/?signin=failed');
    const flow = newFlow(method, isLink ? session!.user.id : undefined, staff);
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
    const failed = '/?signin=failed';
    if (!isOurs || typeof code !== 'string') return res.redirect(failed);
    try {
      const session = sessionOf(req);
      // Someone else signed in here in the meantime
      if (flow.linkTo && flow.linkTo !== session?.user.id) return res.redirect(failed);
      const identity = await identityFrom(flow, code);
      if (flow.linkTo) {
        const result = await link(res, identity, session!);
        if (result === 'linked' && wantsDev(req)) return res.redirect('/api/dev/enter');
        return res.redirect(`/?signin=${result === 'INVALID' ? 'failed' : result}`);
      }
      await signIn(res, identity, session, { at: Date.now(), login: loginOf(identity) });
      res.redirect(wantsDev(req) ? '/api/dev/enter' : flow.staff ? '/admin?signin=done' : '/?signin=ok');
    } catch (err) {
      console.error(`[${flow.method}] sign-in failed:`, (err as Error).message);
      res.redirect(failed);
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
    if (req.body?.change === true && Date.now() - session.startedAt > FRESH_MS) return fail(res, 'FRESH_SIGN_IN');
    const email = parseEmail(req.body?.email);
    if (!email) return fail(res, 'INVALID');
    // Never says whether an account with this address exists
    const retryAt = await codes.send(session.user.id, email, addressOf(req), req.body.lang === 'en' ? 'en' : 'ar');
    if (retryAt) return fail(res, 'LIMIT', retryAt);
    res.json({ ok: true });
  }));

  router.post('/auth/email/verify', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!codes || config.discordOnly) return fail(res, 'NOT_CONFIGURED');
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const [isLink, isChange] = [req.body?.link === true, req.body?.change === true];
    // A new session needs a cookie, which the Activity does not have. It can only add to its account.
    if (bearerOf(req) && !((isLink || isChange) && session.user.kind === 'member')) return fail(res, 'NOT_ALLOWED');
    if (isChange && Date.now() - session.startedAt > FRESH_MS) return fail(res, 'FRESH_SIGN_IN');
    const email = parseEmail(req.body?.email);
    if (!email) return fail(res, 'INVALID');
    if (!(await codes.isRight(session.user.id, email, req.body.code))) return fail(res, 'WRONG_CODE');
    const identity: Identity = { method: 'email', subject: email, label: email };
    if (isChange) {
      const result = await accounts.changeEmail(session.user.id, email);
      if (typeof result === 'string') return fail(res, result);
      if (result.was !== email) await tellByMail(session.user.id, 'email', result.was);
    } else if (isLink) {
      const result = await link(res, identity, session);
      if (result !== 'linked') return fail(res, result);
    } else await signIn(res, identity, session);
    res.json({ ok: true });
  }));

  // --- Username and password ---

  /** Signs this browser in, and lets it keep its own tries for this name. */
  async function enter(res: Response, { userId, username, startedAt }: SignedIn, before?: Session): Promise<void> {
    setCookie(res, KNOWN_COOKIE, knownMark(username), KNOWN_MS);
    await replaceSession(res, userId, 'password', before, startedAt);
  }

  const askerOf = (req: Request, session: Session): Asker => ({
    sessionUserId: session.user.id,
    address: addressOf(req),
    lang: req.body?.lang === 'en' ? 'en' : 'ar',
  });

  router.post('/auth/password/register', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!passwords) return fail(res, 'NOT_CONFIGURED');
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const isMember = session.user.kind === 'member';
    const isLink = req.body?.link === true;
    if (bearerOf(req) && !(isLink && isMember)) return fail(res, 'NOT_ALLOWED');
    const result = await passwords.register(req.body ?? {}, askerOf(req, session), isLink || !isMember ? session.user.id : undefined);
    if (!result.ok) return fail(res, result.code, result.retryAt);
    if ('sent' in result) return void res.json(result);
    if (isLink && isMember) {
      await live.changed(result.userId);
      await tellByMail(result.userId, { added: 'password' });
    } else await enter(res, result, session);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, recoveryCode: result.recoveryCode });
  }));

  router.post('/auth/password/login', limit, handle(async (req, res) => {
    if (!passwords) return fail(res, 'NOT_CONFIGURED');
    if (bearerOf(req)) return fail(res, 'NOT_ALLOWED');
    const result = await passwords.login(req.body ?? {}, addressOf(req), readCookie(req.headers, KNOWN_COOKIE));
    if (!result.ok) return fail(res, result.code, result.retryAt);
    await enter(res, result, sessionOf(req));
    res.json({ ok: true });
  }));

  router.post('/auth/password/reset', limit, handle(async (req, res) => {
    if (!passwords) return fail(res, 'NOT_CONFIGURED');
    if (bearerOf(req)) return fail(res, 'NOT_ALLOWED');
    const result = await passwords.reset(req.body ?? {}, addressOf(req));
    if (!result.ok) return fail(res, result.code, result.retryAt);
    await enter(res, result, sessionOf(req));
    await tellByMail(result.userId, 'password');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, recoveryCode: result.recoveryCode });
  }));

  router.post('/auth/password/reset-by-email', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!passwords || !codes) return fail(res, 'NOT_CONFIGURED');
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    if (bearerOf(req)) return fail(res, 'NOT_ALLOWED');
    const result = await passwords.resetByEmail(req.body ?? {}, askerOf(req, session));
    if (!result.ok) return fail(res, result.code, result.retryAt);
    if ('sent' in result) return void res.json(result);
    await enter(res, result, session);
    await tellByMail(result.userId, 'password');
    res.json({ ok: true });
  }));

  router.post('/auth/password/change', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!passwords) return fail(res, 'NOT_CONFIGURED');
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const { id } = session.user;
    const result = await passwords.change(req.body ?? {}, id);
    if (!result.ok) return fail(res, result.code, result.retryAt);
    if (bearerOf(req)) await sessions.restart(session, result.startedAt);
    else {
      setSessionCookie(res, await sessions.start(id, session.item.method, undefined, result.startedAt));
      await sessions.end(session);
    }
    // This browser keeps its connection, and its seat if it is playing
    await live.changed(id, undefined, { from: session.startedAt, to: result.startedAt });
    await tellByMail(id, 'password');
    res.json({ ok: true });
  }));

  // --- Signing out ---

  router.post('/auth/unlink', limit, handle(async (req, res) => {
    const session = sessionOf(req);
    if (!session) return fail(res, 'SIGN_IN_REQUIRED');
    const { method } = (req.body ?? {}) as { method?: SignInMethod };
    if (method !== 'discord' && method !== 'google' && method !== 'email' && method !== 'password') return fail(res, 'INVALID');
    const email = mailer ? await emailOf(session.user.id) : undefined;
    const result = await accounts.unlink(session.user.id, method);
    if (result !== 'unlinked') return fail(res, result);
    if (email) await tellByMail(session.user.id, { removed: method }, email);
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
