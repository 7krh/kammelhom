import { randomUUID } from 'node:crypto';
import { TICKET_LINES, TICKET_REPLY_LETTERS, type NewTicket, type Ticket, type TicketKind } from '@kammelhom/engine';
import { clean, parseReport } from '../reports/reports.js';
import { inSeconds, update, type Db, type Item, type Key, type Page } from '../store/db.js';

/** What a player wrote to the team, with all that followed. Only the player, the owner and admins see it. */
export interface TicketItem extends Item {
  userId: string;
  kind: TicketKind;
  details: NewTicket['details'];
  /** `staff`: the account id of who answered. Players never get it. */
  lines: { at: number; text: string; staff?: string }[];
  unread?: true;
  /** Between staff. Players never get them. */
  notes?: { at: number; by: string; text: string }[];
  /** The public report that was made of it. */
  problem?: string;
  guest?: true;
}

const DAY_MS = 86_400_000;
const KEPT_MS = 90 * DAY_MS;
const GUEST_KEPT_MS = 30 * DAY_MS;

/** In the index: waiting for the team, since `gsk`. */
export const WAITING = 'TICKETS';
/** Finished at `gsk`. */
export const DONE = 'TICKETS#DONE';
const MINE = 'TICKETS#OF#';
const ownKey = (userId: string, id: string): Key => ({ pk: MINE + userId, sk: id });
export const isTicketKey = ({ pk }: Key): boolean => pk.startsWith(MINE);

const KINDS: readonly TicketKind[] = ['bug', 'idea', 'account'];

export function parseTicket(v: unknown): NewTicket | null {
  const { kind, text, details } = (v ?? {}) as Partial<NewTicket>;
  const report = KINDS.includes(kind!) ? parseReport({ kind: 'bug', text, details: { ...details, error: undefined } }) : null;
  return report && { kind: kind!, text: report.text, details: report.details };
}
export const parseLine = (v: unknown, max = TICKET_REPLY_LETTERS): string => clean(v, max);

export const ticketView = ({ sk, kind, gpk, unread, lines }: TicketItem): Ticket => ({
  id: sk,
  kind,
  waiting: gpk === WAITING,
  unread,
  lines: lines.map(({ at, text, staff }) => ({ at, text, staff: staff ? true : undefined })),
});

/** How long it stays, counted from the last thing that happened. */
export const lasting = (guest: boolean | undefined, now: number) => ({ ttl: inSeconds(now + (guest ? GUEST_KEPT_MS : KEPT_MS)) });

export async function ticketsOf(db: Db, userId: string): Promise<TicketItem[]> {
  return (await db.query<TicketItem>(MINE + userId, { reverse: true, limit: 20 })).items;
}

export async function openTicket(db: Db, userId: string, guest: boolean, { kind, text, details }: NewTicket): Promise<TicketItem> {
  const now = Date.now();
  const time = new Date(now).toISOString();
  const item: TicketItem = {
    ...ownKey(userId, `${time}#${randomUUID().slice(0, 8)}`),
    ...{ gpk: WAITING, gsk: time, ...lasting(guest, now) },
    ...{ userId, kind, details, lines: [{ at: now, text }], guest: guest || undefined },
  };
  await db.write({ put: item, expect: 'new' });
  return item;
}

/** What the player adds. It waits for the team again, from the first line that was not answered. */
export async function addLine(
  db: Db, userId: string, guest: boolean, id: string, text: string, seen: unknown
): Promise<TicketItem | 'NOT_FOUND' | 'ALREADY_DONE' | 'FULL'> {
  let problem: 'NOT_FOUND' | 'ALREADY_DONE' | 'FULL' = 'NOT_FOUND';
  const now = Date.now();
  const changed = await update<TicketItem>(db, ownKey(userId, id), (t) => {
    if (!t) return null;
    if (t.lines.length !== seen) return (problem = 'ALREADY_DONE'), null;
    if (t.lines.length >= TICKET_LINES) return (problem = 'FULL'), null;
    return {
      ...t,
      ...(t.gpk !== WAITING && { gpk: WAITING, gsk: new Date(now).toISOString() }),
      ...lasting(guest, now),
      lines: [...t.lines, { at: now, text }],
      unread: undefined,
      guest: guest || undefined,
    };
  });
  return changed ?? problem;
}

export async function markRead(db: Db, userId: string, id: string): Promise<void> {
  await update<TicketItem>(db, ownKey(userId, id), (t) => (t?.unread ? { ...t, unread: undefined } : null));
}

async function* allOf(db: Db, userId: string): AsyncGenerator<TicketItem> {
  let after: string | undefined;
  do {
    const page: Page<TicketItem> = await db.query<TicketItem>(MINE + userId, { after });
    yield* page.items;
    after = page.next;
  } while (after);
}

export async function forgetTickets(db: Db, userId: string): Promise<void> {
  for await (const { pk, sk } of allOf(db, userId)) await db.write({ remove: { pk, sk } });
}

/** For the player to download: without notes, and without who of the team answered. */
export async function ticketsFor(db: Db, userId: string): Promise<Record<string, unknown>[]> {
  const mine: Record<string, unknown>[] = [];
  for await (const t of allOf(db, userId)) mine.push({ sk: 'TICKET', ...ticketView(t), details: t.details });
  return mine;
}
