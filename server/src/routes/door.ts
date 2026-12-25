import { Router, type Response } from 'express';
import { isToken, randomToken, sha256 } from '../auth/crypto.js';
import { clearCookie, fail, handle, localPath, readCookie, sessionOf, setCookie, setSessionCookie } from '../auth/http.js';
import type { DevPerson } from '../auth/passes.js';
import type { Sessions } from '../auth/sessions.js';
import { loginOf } from '../auth/staff.js';
import { config } from '../config.js';
import { limitByAddress } from '../net/rateLimit.js';
import type { Accounts } from '../store/accounts.js';

/** One for each try, so two tabs do not disturb each other. */
const doorCookie = (state: string) => `door-${state}`;
const DOOR_MS = 10 * 60_000;

/** A page instead of a redirect, so a failure cannot go round in circles. */
function showPage(res: Response, status: number, text: string): void {
  res.status(status).send(
    `<!doctype html><meta name="viewport" content="width=device-width"><title>Kammelhom dev</title><body style="display:grid;place-items:center;min-height:90vh;font:20px sans-serif;background:#dcc9a3;color:#3a2f27"><p>${text}</p>`
  );
}

/** Asks the real site who the pass belongs to. Null if the pass is not good. */
async function personOf(code: string, verifier: string): Promise<DevPerson | null> {
  const res = await fetch(`${config.realSite}/api/dev/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier }),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 403) return null;
  if (!res.ok) throw new Error(`real site: HTTP ${res.status}`);
  const { person } = (await res.json()) as { person?: DevPerson };
  const id: unknown = person?.discordId ?? person?.googleId;
  if (!person || typeof id !== 'string' || !id) throw new Error('real site: no person');
  return person;
}

/** On the dev site: lets in who brings a pass from the real site. See docs/architecture/one-sign-in.md */
export function createDoorRouter(accounts: Accounts, sessions: Sessions): Router {
  const router = Router();
  router.use('/door', limitByAddress('door'));

  async function startSession({ discordId, googleId, name, avatarUrl, role, staffAt }: DevPerson): Promise<string> {
    const identity = discordId ? { method: 'discord' as const, subject: discordId } : { method: 'google' as const, subject: googleId! };
    const userId = await accounts.signIn({ ...identity, label: name, name, avatarUrl });
    await accounts.learnRole(userId, role && role !== 'owner' ? { role, login: loginOf(identity) } : null);
    // Until the real site has this version too, it does not say how they signed in
    const at = role === undefined ? Date.now() : staffAt;
    return sessions.start(userId, identity.method, true, undefined, at ? { at, login: loginOf(identity) } : undefined);
  }

  router.get('/door/start', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!config.realSite) return showPage(res, 503, 'The dev site is not set up yet.');
    const [state, verifier] = [randomToken(), randomToken()];
    setCookie(res, doorCookie(state), `${verifier}.${Buffer.from(localPath(req.query.to)).toString('base64url')}`, DOOR_MS);
    const params = new URLSearchParams({ state, challenge: sha256(verifier, 'base64url'), ...(req.query.staff === '1' && { staff: '1' }) });
    res.redirect(`${config.realSite}/api/dev/enter?${params}`);
  });

  router.get('/door/callback', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { code, state } = req.query;
    const [verifier, to = ''] = isToken(state) ? (readCookie(req.headers, doorCookie(state)) ?? '').split('.') : [];
    if (verifier) clearCookie(res, doorCookie(state as string));
    try {
      const person = config.realSite && isToken(verifier) && isToken(code) ? await personOf(code, verifier) : null;
      if (person) {
        setSessionCookie(res, await startSession(person));
        const before = sessionOf(req);
        if (before) await sessions.end(before);
        return res.redirect(localPath(Buffer.from(to, 'base64url').toString('utf8')));
      }
    } catch (err) {
      console.error('[door] sign-in failed:', (err as Error).message);
    }
    showPage(res, 403, 'Could not open the dev site. <a href="/api/door/start">Try again</a>');
  });

  /** For the Activity, where cookies do not work: it gets the session itself. */
  router.post('/door/pass', handle(async (req, res) => {
    if (!config.realSite) return fail(res, 'NOT_CONFIGURED');
    const { code, verifier } = (req.body ?? {}) as { code?: unknown; verifier?: unknown };
    if (!isToken(code) || !isToken(verifier)) return fail(res, 'INVALID');
    const person = await personOf(code, verifier);
    if (!person) return fail(res, 'NOT_ALLOWED');
    const session = await startSession(person);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, session, name: person.name, avatarUrl: person.avatarUrl });
  }));

  return router;
}
