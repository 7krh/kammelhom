import { Router } from 'express';
import type { ToolUse } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { ToolAnswer } from '../rooms/staffActions.js';
import { actorOf, may } from './gate.js';
import type { AdminLog } from './log.js';

function parseTool(body: unknown): ToolUse | null {
  const { tool, ours, theirs, won } = (body ?? {}) as Record<string, unknown>;
  const isScore = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
  if (tool === 'autoRound') return { tool };
  if (tool === 'score' && isScore(ours) && isScore(theirs)) return { tool, ours, theirs };
  return tool === 'finish' && typeof won === 'boolean' ? { tool, won } : null;
}

const textOf = (use: ToolUse): string =>
  use.tool === 'score' ? `score ${use.ours}-${use.theirs}` : use.tool === 'finish' ? `finish ${use.won ? 'won' : 'lost'}` : use.tool;

/** Only for the dev site: changes the table where the tester sits. */
export function toolRoutes(rooms: RoomManager, log: AdminLog): Router {
  const router = Router();

  router.post('/tools', may('tools'), handle(async (req, res) => {
    const use = parseTool(req.body);
    if (!use) return fail(res, 'INVALID');
    const by = actorOf(req);
    const { answers } = await rooms.askServers<ToolAnswer>({ what: 'tool', userId: by.id, use });
    const answer = answers.find((a) => a !== 'none');
    if (!answer) return fail(res, 'NOT_FOUND');
    if (answer !== 'done') return fail(res, answer);
    await log.add(by, { action: 'tool', text: textOf(use) });
    res.json({ ok: true });
  }));

  return router;
}
