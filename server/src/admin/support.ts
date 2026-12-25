import { randomUUID } from 'node:crypto';
import { Router, type Request, type RequestHandler } from 'express';
import type { AdminTicket, AdminTicketDetail, LogAction } from '@kammelhom/engine';
import { seal, unseal } from '../auth/crypto.js';
import { fail, handle } from '../auth/http.js';
import { isAbove } from '../auth/staff.js';
import type { LiveSide } from '../live/liveSide.js';
import { inBackground } from '../net/background.js';
import { parseReport, type Reports } from '../reports/reports.js';
import type { Accounts, Profile } from '../store/accounts.js';
import type { Db, Key, Write } from '../store/db.js';
import { overLimit } from '../store/limits.js';
import { DONE, isTicketKey, lasting, parseLine, WAITING, type TicketItem } from '../support/tickets.js';
import { actorOf, fresh, may, type Actor } from './gate.js';
import { personOf, type AdminLog } from './log.js';
import { playerView } from './players.js';

const PAGE = 20;
const ANSWER_LETTERS = 2000;
const ANSWERS_AN_HOUR = 60;
const NOTES = 20;

/** Sealed, because the key says whose it is. */
const idOf = ({ pk, sk }: Key): string => seal(JSON.stringify({ pk, sk }));
function keyOf(id: string): Key | null {
  const key = JSON.parse(unseal(id) ?? 'null') as Key | null;
  return key && isTicketKey(key) ? key : null;
}

/** An admin never reads what staff of their own rank or above wrote, nor their own. */
const mayRead = ({ role }: Actor, by: Profile | null): boolean => role === 'owner' || !by || isAbove(role, by);

/** What players wrote to the team. Nothing here gives anybody access to an account. */
export function supportRoutes(db: Db, accounts: Accounts, reports: Reports, log: AdminLog, live: LiveSide): Router {
  const router = Router();
  router.use('/support', may('support'));

  const summary = (t: TicketItem, by: Profile | null): AdminTicket => ({
    id: idOf(t),
    kind: t.kind,
    by: personOf(t.userId, by),
    guest: by ? by.methods.length === 0 : Boolean(t.guest),
    text: t.lines[0].text.slice(0, 120),
    at: Date.parse(t.gsk!),
  });

  async function detail(t: TicketItem, by: Profile | null): Promise<AdminTicketDetail> {
    const ids = [...new Set([...t.lines.map((l) => l.staff), ...(t.notes ?? []).map((n) => n.by)].filter((id) => id !== undefined))];
    const names = new Map(await Promise.all(ids.map(async (id) => [id, (await accounts.get(id))?.displayName ?? ''] as const)));
    return {
      ...summary(t, by),
      waiting: t.gpk === WAITING,
      lines: t.lines.map(({ at, text, staff }) => ({ at, text, staff: staff && names.get(staff) })),
      notes: (t.notes ?? []).map((n) => ({ ...n, by: names.get(n.by)! })),
      details: t.details,
      player: by ? playerView(by) : undefined,
      leaving: by?.deleteAt !== undefined || undefined,
      published: t.problem ? true : undefined,
      issue: t.problem && (await reports.linkOf(t.problem)),
      v: t.v!,
    };
  }

  router.get('/support', handle(async (req, res) => {
    const actor = actorOf(req);
    const closed = req.query.closed === '1';
    const after = typeof req.query.after === 'string' ? (unseal(req.query.after) ?? undefined) : undefined;
    const list = closed ? DONE : WAITING;
    const page = await db.queryIndex<TicketItem>(list, { reverse: closed, limit: PAGE, after });
    const tickets = await Promise.all(page.items.map(async ({ pk, sk }) => {
      // The index can be a moment behind
      const t = await db.get<TicketItem>({ pk, sk });
      const by = t && (await accounts.get(t.userId));
      return t?.gpk === list && mayRead(actor, by) ? summary(t, by) : null;
    }));
    res.json({ ok: true, tickets: tickets.filter((t) => t !== null), next: page.next && seal(page.next) });
  }));

  async function find(req: Request): Promise<{ ticket: TicketItem; by: Profile | null } | null> {
    const key = keyOf(String(req.params.id));
    const ticket = key && (await db.get<TicketItem>(key));
    if (!ticket) return null;
    const by = await accounts.get(ticket.userId);
    return mayRead(actorOf(req), by) ? { ticket, by } : null;
  }

  router.get('/support/:id', handle(async (req, res) => {
    const found = await find(req);
    if (!found) return fail(res, 'NOT_FOUND');
    res.json({ ok: true, ticket: await detail(found.ticket, found.by) });
  }));

  /** Saves what `change` makes of it, unless it changed since this person looked. Null: `change` refuses. */
  const act = (
    action: LogAction | null,
    change: (t: TicketItem, req: Request, now: number) => TicketItem | null,
    save: (t: TicketItem, ...writes: Write[]) => Promise<boolean> = (_t, ...writes) => db.write(...writes)
  ): RequestHandler =>
    handle(async (req, res) => {
      const found = await find(req);
      if (!found) return fail(res, 'NOT_FOUND');
      const { ticket, by } = found;
      if (req.body?.v !== ticket.v) return fail(res, 'ALREADY_DONE');
      const now = Date.now();
      const next = change(ticket, req, now);
      if (!next) return fail(res, 'INVALID');
      const actor = actorOf(req);
      if (action === 'answer' && actor.role !== 'owner') {
        const retryAt = await overLimit(db, 'staff-answers', actor.id, ANSWERS_AN_HOUR, 3_600_000);
        if (retryAt) return fail(res, 'LIMIT', retryAt);
      }
      const line = action && log.line(actor, { action, about: ticket.userId });
      const saved = { ...next, ...lasting(by ? by.methods.length === 0 : ticket.guest, now) };
      const isDone = await save(saved, { put: saved, expect: ticket.v! }, ...(line ? [{ put: line, expect: 'new' as const }] : []));
      if (!isDone) return fail(res, 'ALREADY_DONE');
      if (action === 'answer') inBackground(live.ask({ what: 'told', userId: ticket.userId }), 'support');
      res.json({ ok: true, ticket: await detail({ ...saved, v: ticket.v! + 1 }, by) });
    });
  const moved = (list: string, now: number) => ({ gpk: list, gsk: new Date(now).toISOString() });

  router.post('/support/:id/answer', act('answer', (t, req, now) => {
    const text = parseLine(req.body?.text, ANSWER_LETTERS);
    return text ? { ...t, ...moved(DONE, now), lines: [...t.lines, { at: now, text, staff: actorOf(req).id }], unread: true } : null;
  }));
  router.post('/support/:id/close', act('closeTicket', (t, _req, now) => (t.gpk === WAITING ? { ...t, ...moved(DONE, now) } : null)));
  router.post('/support/:id/reopen', act('openTicket', (t, _req, now) => (t.gpk === DONE ? { ...t, ...moved(WAITING, now) } : null)));
  router.post('/support/:id/note', act(null, (t, req, now) => {
    const text = parseLine(req.body?.text);
    return text ? { ...t, notes: [...(t.notes ?? []), { at: now, by: actorOf(req).id, text }].slice(-NOTES) } : null;
  }));

  const report = (t: TicketItem, text: unknown) =>
    parseReport({ kind: t.kind === 'idea' ? 'idea' : 'bug', text, details: { ...t.details, error: undefined } });
  router.post('/support/:id/publish', may('settings'), fresh, (req, res, next) =>
    act(
      'publish',
      (t) => (!t.problem && report(t, req.body?.text)?.text ? { ...t, problem: randomUUID() } : null),
      (t, ...writes) => reports.add(report(t, req.body?.text)!, t.problem, ...writes)
    )(req, res, next)
  );

  return router;
}
