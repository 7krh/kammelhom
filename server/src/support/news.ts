import { alertOwner } from '../admin/alerts.js';
import { config } from '../config.js';
import type { Db, Item } from '../store/db.js';
import { WAITING, type TicketItem } from './tickets.js';

interface ToldItem extends Item {
  at: number;
  /** The newest one that was counted. */
  upTo: string;
}

const KEY = { pk: 'TICKETS_TOLD', sk: 'TOLD' };
const HOUR_MS = 3_600_000;
const NAMES = { bug: 'problems', idea: 'ideas', account: 'account' };

/** Tells the staff channel how many new messages came, at most once an hour and without what they say. */
export async function tellAboutTickets(db: Db, now = Date.now()): Promise<void> {
  if (!config.discordBotToken || !config.discordStaffChannel) return;
  const told = await db.get<ToldItem>(KEY);
  if (told && now - told.at < HOUR_MS) return;
  const { items, next } = await db.queryIndex<TicketItem>(WAITING, { limit: 100 });
  const fresh = items.filter((t) => t.gsk! > (told?.upTo ?? ''));
  if (fresh.length === 0) return;
  const mark: ToldItem = { ...KEY, at: now, upTo: items.at(-1)!.gsk! };
  if (!(await db.write({ put: mark, expect: told?.v ?? 'new' }))) return; // another server was faster
  const kinds = (['account', 'bug', 'idea'] as const)
    .map((kind) => [fresh.filter((t) => t.kind === kind).length, NAMES[kind]] as const)
    .filter(([n]) => n > 0)
    .map(([n, name]) => `${n} ${name}`);
  alertOwner(`💬 Support: ${fresh.length} new (${kinds.join(', ')}), ${items.length}${next ? '+' : ''} waiting. ${config.publicUrl}/admin#/support`);
}
