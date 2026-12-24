import { randomUUID } from 'node:crypto';
import { RANKED_FILL_MS, type QueueStatus } from '@kammelhom/engine';
import { fillTable, isComputer } from './computers.js';
import { newMatchId } from './matches.js';
import { findTables, type Four, type Waiting } from './matchmaker.js';

/**
 * The ranked queue as plain data. All servers share one copy and change it only through these functions,
 * each time as "read, change, save if nobody else did", so two servers can never use a player twice.
 */
export interface QueueState {
  waiting: Entry[];
  offers: Offer[];
  /** News for players, kept long enough for every server to pass it on. */
  notices: Notice[];
  /** The next look for tables. */
  matchAt: number;
}

export interface Entry extends Waiting {
  /** When a server last saw the player connected. */
  seenAt: number;
  /** How long this player waits for people, as a part of `QUEUE.fillMs`. See `patience`. */
  patience?: number;
}

export interface Offer {
  /** Also the id of the match it becomes. */
  id: string;
  /** By seat. */
  players: [Entry, Entry, Entry, Entry];
  /** By then a server has started it, or its players wait again. */
  expiresAt: number;
  searching: number;
}

export type Notice = { id: string; at: number; userId: string } & (
  | { event: 'queue:ended'; data: { reason: 'removed' | 'closed' | 'paused' } }
  | { event: 'ranked:start'; data: { matchId: string; roomId: string; seat: number } }
);

export const QUEUE = {
  /** How long a player without a connection keeps their place. */
  graceMs: 20_000,
  /** Only players seen this recently get a match. */
  presentMs: 8000,
  matchEveryMs: 1000,
  /** Then computer players take the empty seats. */
  fillMs: RANKED_FILL_MS,
  /** Then any server may start a match whose own server did not. */
  startAloneMs: 3000,
  /** A match that no server could start by then goes back to the queue. */
  startWithinMs: 20_000,
  noticeMs: 20_000,
};

/** From a third to all of what staff set, so computers do not come at the same moment for everybody. */
export const patience = (fillSec: number): number => (((1 + 2 * Math.random()) / 3) * fillSec * 1000) / RANKED_FILL_MS;

export const emptyQueue = (): QueueState => ({ waiting: [], offers: [], notices: [], matchAt: 0 });

export const isIdle = (q: QueueState): boolean => q.waiting.length + q.offers.length + q.notices.length === 0;

const offerOf = (q: QueueState, userId: string) => q.offers.find((o) => o.players.some((p) => p.userId === userId));

function notify(q: QueueState, userId: string, now: number, news: Pick<Notice, 'event' | 'data'>): void {
  q.notices.push({ id: randomUUID(), at: now, userId, ...news } as Notice);
}

/** Someone already in the queue, or in an offer, keeps their place. */
export function join(q: QueueState, entry: Entry): void {
  if (offerOf(q, entry.userId)) return;
  const known = q.waiting.find((p) => p.userId === entry.userId);
  if (known) known.seenAt = entry.seenAt;
  else q.waiting.push(entry);
}

/** Gives a match up. Everyone but `out` waits on, as if nothing had happened. */
function cancel(q: QueueState, offer: Offer, out: string[], now: number): void {
  q.offers = q.offers.filter((o) => o !== offer);
  for (const player of offer.players) {
    if (isComputer(player.userId)) continue;
    if (out.includes(player.userId)) notify(q, player.userId, now, { event: 'queue:ended', data: { reason: 'removed' } });
    else q.waiting.push({ ...player, seenAt: now });
  }
}

/** False when the player's match is starting already. */
export function stopWaiting(q: QueueState, userId: string): boolean {
  if (offerOf(q, userId)) return false;
  q.waiting = q.waiting.filter((p) => p.userId !== userId);
  return true;
}

/** The connection is gone. The place stays for a while, but there is no match until the player is back. */
export function lostConnection(q: QueueState, userId: string, now: number): void {
  const entry = q.waiting.find((p) => p.userId === userId);
  if (entry) entry.seenAt = Math.min(entry.seenAt, now - QUEUE.presentMs);
}

/** The match exists: tell its players where to go. False if the offer was given up in the meantime. */
export function started(q: QueueState, offerId: string, roomId: string, now: number): boolean {
  const offer = q.offers.find((o) => o.id === offerId);
  // Another server may have started it at the same moment
  if (!offer) return q.notices.some((n) => n.event === 'ranked:start' && n.data.matchId === offerId);
  q.offers = q.offers.filter((o) => o !== offer);
  offer.players.forEach(({ userId }, seat) => {
    if (!isComputer(userId)) notify(q, userId, now, { event: 'ranked:start', data: { matchId: offerId, roomId, seat } });
  });
  return true;
}

/** Some of the four cannot play after all: the others wait again. */
export function failed(q: QueueState, offerId: string, blocked: string[], now: number): void {
  const offer = q.offers.find((o) => o.id === offerId);
  if (offer) cancel(q, offer, blocked, now);
}

/** Nobody waits any more. Matches that are starting go on. */
export function endSearch(q: QueueState, reason: 'closed' | 'paused', now: number): void {
  for (const { userId } of q.waiting) notify(q, userId, now, { event: 'queue:ended', data: { reason } });
  q.waiting = [];
}

/** What time alone changes. `here` are the players connected to the calling server. Returns the new matches, for it to start. */
export function advance(
  q: QueueState,
  now: number,
  here: ReadonlySet<string>,
  open: boolean,
  random: () => number = Math.random
): Offer[] {
  q.notices = q.notices.filter((n) => now - n.at < QUEUE.noticeMs);
  for (const p of q.waiting) {
    // Not at every call, or each server would save the queue all the time
    if (here.has(p.userId) && now - p.seenAt > QUEUE.graceMs / 4) p.seenAt = now;
  }

  for (const offer of [...q.offers]) if (now > offer.expiresAt) cancel(q, offer, [], now);
  q.waiting = q.waiting.filter((p) => now - p.seenAt < QUEUE.graceMs);

  const found: Offer[] = [];

  if (!open) {
    endSearch(q, 'closed', now);
  } else if (now >= q.matchAt) {
    const isLate = (p: Entry) => now - p.since >= QUEUE.fillMs * (p.patience ?? 1);
    const present = () => q.waiting.filter((p) => now - p.seenAt < QUEUE.presentMs);
    if (present().length < 4 && !present().some(isLate)) return found;
    q.matchAt = now + QUEUE.matchEveryMs;
    const searching = searchingIn(q);
    const offer = (four: Four) => {
      const players = four.map((p): Entry => ({ seenAt: now, ...p })) as Offer['players'];
      found.push({ id: newMatchId(now), players, expiresAt: now + QUEUE.startWithinMs, searching });
      q.waiting = q.waiting.filter((p) => !four.includes(p));
    };
    findTables(present(), now, random).forEach(offer);
    for (let late; (late = present().filter(isLate).sort((a, b) => a.since - b.since)[0]); ) {
      const taken = new Set([...late.partners, ...[...q.offers, ...found].flatMap((o) => o.players.map((p) => p.userId))]);
      offer(fillTable(late, present(), now, taken, random));
    }
    q.offers.push(...found);
  }
  return found;
}

export const searchingIn = (q: QueueState) =>
  q.waiting.length + q.offers.reduce((n, o) => n + o.players.filter((p) => !isComputer(p.userId)).length, 0);

/** What one player is told. Nobody learns who the others are before the match. */
export function statusFor(q: QueueState, userId: string): QueueStatus | null {
  const entry = offerOf(q, userId)?.players.find((p) => p.userId === userId) ?? q.waiting.find((p) => p.userId === userId);
  return entry ? { waitingSince: entry.since, searching: searchingIn(q) } : null;
}
