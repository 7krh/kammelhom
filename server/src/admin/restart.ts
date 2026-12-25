import { Router } from 'express';
import { fail, handle } from '../auth/http.js';
import { inSeconds, type Db, type Item } from '../store/db.js';
import { actorOf, fresh, may } from './gate.js';
import type { AdminLog } from './log.js';

const KEY = { pk: 'SITE', sk: 'RESTART' };
const AGAIN_MS = 5 * 60_000;
interface RestartItem extends Item {
  again: number;
}

/** Starts new game servers in place of the running ones. `service` is `cluster/service`. */
export function ecsRestart(service: string): () => Promise<void> {
  const [cluster, name] = service.split('/');
  return async () => {
    // Loaded only when needed: it would slow down every start of a Lambda
    const { ECSClient, UpdateServiceCommand } = await import('@aws-sdk/client-ecs');
    await new ECSClient({}).send(new UpdateServiceCommand({ cluster, service: name, forceNewDeployment: true }));
  };
}

/** `restart`: null where there is nothing to restart. */
export function restartRoutes(db: Db, log: AdminLog, restart: (() => Promise<void>) | null): Router {
  const router = Router();

  router.post('/restart', may('restart'), fresh, handle(async (req, res) => {
    if (!restart) return fail(res, 'NOT_CONFIGURED');
    // Written first, in one step with the log: so it is once for all doors, and never without a line
    const last = () => db.get<RestartItem>(KEY);
    const before = await last();
    if (before) return fail(res, 'LIMIT', before.again);
    const again = Date.now() + AGAIN_MS;
    const item: RestartItem = { ...KEY, again, ttl: inSeconds(again) };
    const line = log.line(actorOf(req), { action: 'restart' });
    if (!(await db.write({ put: item, expect: 'new' }, { put: line, expect: 'new' }))) {
      return fail(res, 'LIMIT', (await last())?.again);
    }
    try {
      await restart();
    } catch (err) {
      await db.write({ remove: KEY });
      throw err;
    }
    res.json({ ok: true });
  }));

  return router;
}
