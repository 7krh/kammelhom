import { Router } from 'express';
import type { DevSite } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { config } from '../config.js';
import { actorOf, may } from './gate.js';
import type { AdminLog } from './log.js';

const WORKFLOW = 'dev-site.yml';
/** GitHub needs a moment before it lists a job that was just asked for. */
const LISTED_MS = 20_000;

const github = (path: string, body?: object) =>
  fetch(`https://api.github.com/repos/${config.githubRepo}/actions/workflows/${WORKFLOW}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${config.githubSwitchToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'kammelhom',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });

/** Its menu is always up. Without a game server this address answers 503, and otherwise that strangers may not enter. */
const isAwake = () =>
  fetch(new URL('/server/api/health', config.devSite), { redirect: 'manual', signal: AbortSignal.timeout(5000) }).then((r) => r.status < 500, () => false);

/** Turns the dev site on and off, from the real site. A job on GitHub does the work. */
export function devSiteRoutes(log: AdminLog): Router {
  const router = Router();
  const canSwitch = Boolean(config.githubRepo && config.githubSwitchToken);
  let askedAt = 0;
  router.use('/dev-site', may('devSite'));

  async function isChanging(): Promise<boolean> {
    if (!canSwitch) return false;
    if (Date.now() - askedAt < LISTED_MS) return true;
    const res = await github('runs?event=workflow_dispatch&per_page=1');
    if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
    const { workflow_runs } = (await res.json()) as { workflow_runs: { status: string }[] };
    return workflow_runs.some((r) => r.status !== 'completed');
  }

  router.get('/dev-site', handle(async (_req, res) => {
    const [awake, changing] = await Promise.all([
      isAwake(),
      isChanging().catch((err: Error) => {
        console.error('[dev site]', err.message);
        return false;
      }),
    ]);
    const page = `https://github.com/${config.githubRepo}/actions/workflows/${WORKFLOW}`;
    res.json({ ok: true, awake, changing, canSwitch, page } satisfies DevSite & { ok: true });
  }));

  router.post('/dev-site', handle(async (req, res) => {
    const awake: unknown = req.body?.awake;
    if (typeof awake !== 'boolean' || !canSwitch) return fail(res, 'INVALID');
    if (await isChanging()) return fail(res, 'ALREADY_DONE');
    const answer = await github('dispatches', { ref: 'main', inputs: { action: awake ? 'wake' : 'sleep' } });
    if (!answer.ok) throw new Error(`GitHub: HTTP ${answer.status}`);
    askedAt = Date.now();
    await log.add(actorOf(req), { action: 'devSite', text: awake ? 'wake' : 'sleep' });
    res.json({ ok: true });
  }));

  return router;
}
