import { Router, type Request } from 'express';
import { STAFF_FRESH_MS } from '@kammelhom/engine';
import { isToken } from '../auth/crypto.js';
import { clearCookie, fail, handle, readCookie, sessionOf, setCookie } from '../auth/http.js';
import type { Passes } from '../auth/passes.js';
import { config } from '../config.js';
import { limitByAddress } from '../net/rateLimit.js';

const REQUEST_COOKIE = 'dev_request';
const REQUEST_MS = 10 * 60_000;

/** Whether this browser was on its way to the dev site when it had to sign in. */
export const wantsDev = (req: Request): boolean => readCookie(req.headers, REQUEST_COOKIE) !== undefined;

/** On the real site: gives developers passes for the dev site. See docs/architecture/one-sign-in.md */
export function createDevRouter(passes: Passes): Router {
  const router = Router();
  router.use('/dev', limitByAddress('dev'));

  router.get('/dev/enter', handle(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const [state, challenge, staff] =
      req.query.state === undefined
        ? (readCookie(req.headers, REQUEST_COOKIE) ?? '').split('.')
        : [req.query.state, req.query.challenge, req.query.staff === '1' ? 'staff' : ''];
    const session = sessionOf(req);
    const isMember = session?.user.kind === 'member';
    if (!isToken(state) || !isToken(challenge)) {
      // The button in the game, or a request that waited too long: dev starts the request, and it comes back here
      return res.redirect(isMember ? `${config.devSite}/api/door/start` : '/');
    }
    const remember = () => setCookie(res, REQUEST_COOKIE, `${state}.${challenge}.${staff ? 'staff' : ''}`, REQUEST_MS);
    if (!isMember) {
      remember();
      return res.redirect('/?signin=needed');
    }
    // Dev asks for this only when a role has to be proven again
    if (staff && session.staffMethod && Date.now() - (session.item.staff?.at ?? 0) > STAFF_FRESH_MS) {
      remember();
      return res.redirect(`/api/auth/${session.staffMethod}/start?staff=1`);
    }
    clearCookie(res, REQUEST_COOKIE);
    const code = await passes.create(session, challenge);
    // The address comes only from the setting, or a link could send a pass somewhere else
    res.redirect(code ? `${config.devSite}/api/door/callback?${new URLSearchParams({ code, state })}` : '/');
  }));

  /** For the Activity, which cannot follow redirects. */
  router.post('/dev/pass', handle(async (req, res) => {
    const session = sessionOf(req);
    if (session?.user.kind !== 'member') return fail(res, 'SIGN_IN_REQUIRED');
    const challenge: unknown = req.body?.challenge;
    if (!isToken(challenge)) return fail(res, 'INVALID');
    const code = await passes.create(session, challenge);
    if (!code) return fail(res, 'NOT_ALLOWED');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, code });
  }));

  /** The server of the dev site asks who a pass belongs to. */
  router.post('/dev/token', handle(async (req, res) => {
    const { code, verifier } = (req.body ?? {}) as { code?: unknown; verifier?: unknown };
    if (!isToken(code) || !isToken(verifier)) return fail(res, 'INVALID');
    const person = await passes.redeem(code, verifier);
    if (!person) return fail(res, 'NOT_ALLOWED');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, person });
  }));

  return router;
}
