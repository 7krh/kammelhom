import { randomUUID } from 'node:crypto';
import { RANKED_FILL_MS, type QueueOffer, type QueueStatus } from '@kammelhom/engine';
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
  /** How much of `QUEUE.fillMs` this player waits for people, from a third to all of it. */
  patience?: number;
}

export interface Offer {
  /** Also the id of the match it becomes. */
  id: string;
  /** By seat. */
  players: [Entry, Entry, Entry, Entry];
  accepted: string[];
  /** When the fourth player accepted. */
  acceptedAt?: number;
  expiresAt: number;
  searching: number;
}

export type Notice = { id: string; at: number; userId: string } & (
  | { event: 'queue:ended'; data: { reason: 'declined' | 'other_declined' | 'closed'; backInQueue: boolean } }
  | { event: 'ranked:start'; data: { matchId: string; roomId: string; seat: number } }
);

export const QUEUE = {
  acceptMs: 15_000,
  /** How long a player without a connection keeps their place. */
  graceMs: 20_000,
  matchEveryMs: 1000,
  /** Then computer players take the empty seats. */
  fillMs: RANKED_FILL_MS,
  /** An accepted match that no server could start by then goes back to the queue. */
  startWithinMs: 20_000,
  noticeMs: 20_000,
};

export const emptyQueue = (): QueueState => ({ waiting: [], offers: [], notices: [], matchAt: 0 });

export const isIdle = (q: QueueState): boolean => q.waiting.length + q.offers.length + q.notices.length === 0;

const offerOf = (q: QueueState, userId: string) => q.offers.find((o) => o.players.some((p) => p.userId === userId));
export const isAccepted = (o: Offer): boolean => o.accepted.length === 4;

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

/** Ends an offer. Everyone but `out` waits again, as if nothing had happened. */
function cancel(q: QueueState, offer: Offer, out: string[], now: number): void {
  q.offers = q.offers.filter((o) => o !== offer);
  for (const player of offer.players) {
    if (isComputer(player.userId)) continue;
    const isOut = out.includes(player.userId);
    if (!isOut) q.waiting.push({ ...player, seenAt: now });
    notify(q, player.userId, now, {
      event: 'queue:ended',
      data: { reason: isOut ? 'declined' : 'other_declined', backInQueue: !isOut },
    });
  }
}

/** Returns true when leaving meant turning down a match. */
export function leave(q: QueueState, userId: string, now: number): boolean {
  q.waiting = q.waiting.filter((p) => p.userId !== userId);
  const offer = offerOf(q, userId);
  return offer ? answer(q, offer.id, userId, false, now) === 'declined' : false;
}

/** Leaves the waiting players only. False when the player has an offer. */
export function stopWaiting(q: QueueState, userId: string): boolean {
  if (offerOf(q, userId)) return false;
  q.waiting = q.waiting.filter((p) => p.userId !== userId);
  return true;
}

export function answer(
  q: QueueState,
  offerId: string,
  userId: string,
  accept: boolean,
  now: number
): 'accepted' | 'declined' | 'gone' {
  const offer = offerOf(q, userId);
  // Once all four agreed the match is starting, and nobody can step back any more
  if (offer?.id !== offerId || isAccepted(offer) || offer.expiresAt <= now) return 'gone';
  if (!accept) {
    cancel(q, offer, [userId], now);
    return 'declined';
  }
  if (!offer.accepted.includes(userId)) offer.accepted.push(userId);
  if (isAccepted(offer)) offer.acceptedAt = now;
  return 'accepted';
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

/**
 * What time alone changes. `here` are the players connected to the calling server. Returns those who let
 * an offer run out.
 */
export function advance(
  q: QueueState,
  now: number,
  here: ReadonlySet<string>,
  open: boolean,
  random: () => number = Math.random
): string[] {
  q.notices = q.notices.filter((n) => now - n.at < QUEUE.noticeMs);
  for (const p of q.waiting) {
    // Not at every call, or each server would save the queue all the time
    if (here.has(p.userId) && now - p.seenAt > QUEUE.graceMs / 4) p.seenAt = now;
  }

  const silent: string[] = [];
  for (const offer of [...q.offers]) {
    if (isAccepted(offer)) {
      if (now > offer.expiresAt + QUEUE.startWithinMs) cancel(q, offer, [], now);
    } else if (now >= offer.expiresAt) {
      const missing = offer.players.map((p) => p.userId).filter((id) => !offer.accepted.includes(id));
      silent.push(...missing);
      cancel(q, offer, missing, now);
    }
  }
  q.waiting = q.waiting.filter((p) => now - p.seenAt < QUEUE.graceMs);

  if (!open) {
    for (const { userId } of q.waiting) {
      notify(q, userId, now, { event: 'queue:ended', data: { reason: 'closed', backInQueue: false } });
    }
    q.waiting = [];
  } else if (now >= q.matchAt) {
    const isLate = (p: Entry) => now - p.since >= QUEUE.fillMs * (p.patience ?? 1);
    if (q.waiting.length < 4 && !q.waiting.some(isLate)) return silent;
    q.matchAt = now + QUEUE.matchEveryMs;
    const searching = searchingIn(q);
    const offer = (four: Four) => {
      // Computer players always accept
      const accepted = four.map((p) => p.userId).filter(isComputer);
      const players = four.map((p): Entry => ({ seenAt: now, ...p })) as Offer['players'];
      q.offers.push({ id: newMatchId(now), players, accepted, expiresAt: now + QUEUE.acceptMs, searching });
      q.waiting = q.waiting.filter((p) => !four.includes(p));
    };
    findTables(q.waiting, now, random).forEach(offer);
    for (let late; (late = q.waiting.filter(isLate).sort((a, b) => a.since - b.since)[0]); ) {
      const taken = new Set([...late.partners, ...q.offers.flatMap((o) => o.players.map((p) => p.userId))]);
      offer(fillTable(late, q.waiting, now, taken, random));
    }
  }
  return silent;
}

const searchingIn = (q: QueueState) =>
  q.waiting.length + q.offers.reduce((n, o) => n + (isAccepted(o) ? 0 : o.players.filter((p) => !isComputer(p.userId)).length), 0);

/** What one player is told. Nobody learns who the others are before everyone has accepted. */
export function viewFor(q: QueueState, userId: string): { status: QueueStatus | null; offer: QueueOffer | null } {
  const offer = offerOf(q, userId);
  const entry = offer?.players.find((p) => p.userId === userId) ?? q.waiting.find((p) => p.userId === userId);
  return {
    status: entry ? { waitingSince: entry.since, searching: searchingIn(q) } : null,
    offer: offer ? { offerId: offer.id, expiresAt: offer.expiresAt, accepted: offer.accepted.length } : null,
  };
}
