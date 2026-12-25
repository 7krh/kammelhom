import { Router } from 'express';
import type { GameServerSwitched } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { config } from '../config.js';
import { actorOf, may } from './gate.js';
import type { AdminLog } from './log.js';

/** Sets how many game servers run. False when the site sleeps: then there is nothing to turn on. `service` is `cluster/service`. */
export function ecsSwitch(service: string): (count: number) => Promise<boolean> {
  const [cluster, name] = service.split('/');
  return async (count) => {
    const { ECSClient, UpdateServiceCommand } = await import('@aws-sdk/client-ecs'); // see ecsRestart
    try {
      await new ECSClient({}).send(new UpdateServiceCommand({ cluster, service: name, desiredCount: count }));
      return true;
    } catch (err) {
      if (['ServiceNotFoundException', 'ServiceNotActiveException'].includes((err as Error).name)) return false;
      throw err;
    }
  };
}

/** Only on the dev site: turns its game server off and on, to see what players see without one. */
export function gameServerRoutes(log: AdminLog, turn: (count: number) => Promise<boolean>): Router {
  const router = Router();
  router.post('/game-server', may('restart'), handle(async (req, res) => {
    const on: unknown = req.body?.on;
    if (typeof on !== 'boolean') return fail(res, 'INVALID');
    const done = await turn(on ? 1 : 0);
    if (done) await log.add(actorOf(req), { action: 'devSite', text: on ? 'wake' : 'sleep' });
    res.json({ ok: true, asleep: !done, wakePage: config.wakePage } satisfies GameServerSwitched & { ok: true });
  }));
  return router;
}
