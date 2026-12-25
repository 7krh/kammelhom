import { Router, type Request } from 'express';
import { OPEN_TICKETS, type NewTicket } from '@kammelhom/engine';
import { fail, handle, playerOf } from '../auth/http.js';
import type { SessionUser } from '../auth/sessions.js';
import { addressOf } from '../net/address.js';
import type { Db } from '../store/db.js';
import { overLimit } from '../store/limits.js';
import { addLine, markRead, openTicket, parseLine, parseTicket, ticketsOf, ticketView, WAITING, type TicketItem } from '../support/tickets.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

type Started = { ticket: TicketItem } | { code: 'FULL' | 'LIMIT'; retryAt?: number };

/** A new message to the team, if this player may still send one. */
export async function startTicket(db: Db, req: Request, { id, kind }: SessionUser, ticket: NewTicket): Promise<Started> {
  if ((await ticketsOf(db, id)).filter((t) => t.gpk === WAITING).length >= OPEN_TICKETS) return { code: 'FULL' };
  const guest = kind === 'guest';
  const retryAt =
    (await overLimit(db, 'ticket', id, 3, DAY_MS)) ??
    // Guests cost nothing to make, so for them the address and all together count too
    (guest ? ((await overLimit(db, 'ticket-address', addressOf(req), 5, DAY_MS)) ?? (await overLimit(db, 'ticket-guests', 'all', 100, DAY_MS))) : null);
  return retryAt ? { code: 'LIMIT', retryAt } : { ticket: await openTicket(db, id, guest, ticket) };
}

/** Also for banned players: this is where they ask why. */
export function createSupportRouter(db: Db): Router {
  const router = Router();

  router.get('/support', handle(async (req, res) => {
    const player = playerOf(req);
    if (!player) return fail(res, 'SIGN_IN_REQUIRED');
    res.json({ ok: true, tickets: (await ticketsOf(db, player.id)).map(ticketView) });
  }));

  router.post('/support', handle(async (req, res) => {
    const player = playerOf(req);
    if (!player) return fail(res, 'SIGN_IN_REQUIRED');
    const ticket = parseTicket(req.body);
    if (!ticket) return fail(res, 'INVALID');
    const started = await startTicket(db, req, player, ticket);
    if ('code' in started) return fail(res, started.code, started.retryAt);
    res.json({ ok: true, ticket: ticketView(started.ticket) });
  }));

  router.post('/support/:id/reply', handle(async (req, res) => {
    const player = playerOf(req);
    if (!player) return fail(res, 'SIGN_IN_REQUIRED');
    const text = parseLine(req.body?.text);
    if (!text) return fail(res, 'INVALID');
    const retryAt = await overLimit(db, 'ticket-line', player.id, 10, HOUR_MS);
    if (retryAt) return fail(res, 'LIMIT', retryAt);
    const changed = await addLine(db, player.id, player.kind === 'guest', String(req.params.id), text, req.body?.seen);
    if (typeof changed === 'string') return fail(res, changed);
    res.json({ ok: true, ticket: ticketView(changed) });
  }));

  router.post('/support/:id/read', handle(async (req, res) => {
    const player = playerOf(req);
    if (!player) return fail(res, 'SIGN_IN_REQUIRED');
    await markRead(db, player.id, String(req.params.id));
    res.json({ ok: true });
  }));

  return router;
}
