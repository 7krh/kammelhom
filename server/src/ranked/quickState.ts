import { randomUUID } from 'node:crypto';
import { QUICK_FILL_MS, type QuickStatus } from '@kammelhom/engine';
import { newMatchId } from './matches.js';

/** Quick play as plain data, shared and changed like the ranked queue. First come, first served. */
export interface QuickState {
  waiting: QuickEntry[];
  /** Tables being made. */
  opening: Opening[];
  /** Players whose table is ready, kept long enough for every server to seat its own. */
  starts: QuickStart[];
}

export interface QuickEntry {
  userId: string;
  /** For guests who picked no name. */
  playerName: string;
  since: number;
  /** When a server last saw the player connected. */
  seenAt: number;
  /** The page that gets the seat: the last one that asked or was opened. */
  socketId: string;
}

export interface Opening {
  roomId: string;
  at: number;
  /** By seat, from the first: one to four. */
  players: QuickEntry[];
}

export interface QuickStart {
  id: string;
  roomId: string;
  at: number;
  player: QuickEntry;
}

export const QUICK = {
  /** After this long computers take the seats that are still empty. */
  fillMs: QUICK_FILL_MS,
  /** How long a player without a connection keeps their place. */
  graceMs: 20_000,
  /** Only players seen this recently get a table. */
  presentMs: 8000,
  /** How often a connected player is marked as seen. */
  seenEveryMs: 5000,
  /** A table no server could make by then: its players wait again. */
  openWithinMs: 20_000,
  /** Longer than a table waits for its players, also when it moves to another server in that time. */
  startMs: 40_000,
  /** How long a table waits for its four players. */
  seatMs: 8000,
};

export const quickRoomId = (now: number): string => `QUICK-${newMatchId(now)}`;

export const emptyQuick = (): QuickState => ({ waiting: [], opening: [], starts: [] });

export const isQuickIdle = (q: QuickState): boolean => q.waiting.length + q.opening.length + q.starts.length === 0;

const entryOf = (q: QuickState, userId: string): QuickEntry | undefined =>
  [...q.waiting, ...q.opening.flatMap((o) => o.players)].find((p) => p.userId === userId);

export function joinQuick(q: QuickState, entry: QuickEntry): void {
  const known = entryOf(q, entry.userId);
  if (known) Object.assign(known, { ...entry, since: known.since });
  else q.waiting.push(entry);
}

/** Gives up a table that is being made. Everyone but `out` waits again, as if nothing had happened. */
export function cancelOpening(q: QuickState, roomId: string, out: string[]): void {
  const opening = q.opening.find((o) => o.roomId === roomId);
  if (!opening) return;
  q.opening = q.opening.filter((o) => o !== opening);
  q.waiting.push(...opening.players.filter((p) => !out.includes(p.userId)));
}

export function leaveQuick(q: QuickState, userId: string): void {
  q.waiting = q.waiting.filter((p) => p.userId !== userId);
  const opening = q.opening.find((o) => o.players.some((p) => p.userId === userId));
  if (opening) cancelOpening(q, opening.roomId, [userId]);
}

/** A new page of a player who waits: it gets the seat. */
export function movedTo(q: QuickState, userId: string, socketId: string): void {
  const entry = entryOf(q, userId);
  if (entry) entry.socketId = socketId;
}

/** The connection is gone. The place stays for a while, but no table is made until the player is back. */
export function lostConnection(q: QuickState, userId: string, socketId: string, now: number): void {
  const entry = entryOf(q, userId);
  if (entry?.socketId === socketId) entry.seenAt = Math.min(entry.seenAt, now - QUICK.presentMs);
}

/** What time alone changes. `here` are the connections of the calling server. Returns the new tables. */
export function advanceQuick(q: QuickState, now: number, here: { userId: string; socketId: string }[]): Opening[] {
  q.starts = q.starts.filter((s) => now - s.at < QUICK.startMs);
  for (const p of [...q.waiting, ...q.opening.flatMap((o) => o.players)]) {
    const pages = here.filter((s) => s.userId === p.userId).map((s) => s.socketId);
    const isHere = pages.includes(p.socketId);
    if (now - p.seenAt < (isHere ? QUICK.seenEveryMs : QUICK.presentMs) || pages.length === 0) continue;
    p.seenAt = now;
    if (!isHere) p.socketId = pages.at(-1)!; // the page that asked was closed, but another one is open
  }
  for (const o of [...q.opening]) if (now - o.at > QUICK.openWithinMs) cancelOpening(q, o.roomId, []);
  q.waiting = q.waiting.filter((p) => now - p.seenAt < QUICK.graceMs);

  const made: Opening[] = [];
  const ready = q.waiting.filter((p) => now - p.seenAt < QUICK.presentMs).sort((a, b) => a.since - b.since);
  while (ready.length >= 4) made.push({ roomId: quickRoomId(now), at: now, players: ready.splice(0, 4) });
  if (ready.length > 0 && now - ready[0].since >= QUICK.fillMs) made.push({ roomId: quickRoomId(now), at: now, players: ready });
  q.opening.push(...made);
  q.waiting = q.waiting.filter((p) => !made.some((o) => o.players.includes(p)));
  return made;
}

/** The table exists: its players may sit down. False if it was given up in the meantime. */
export function quickStarted(q: QuickState, roomId: string, now: number): boolean {
  const opening = q.opening.find((o) => o.roomId === roomId);
  // Another server may have finished it at the same moment
  if (!opening) return q.starts.some((s) => s.roomId === roomId);
  q.opening = q.opening.filter((o) => o !== opening);
  q.starts.push(...opening.players.map((player) => ({ id: randomUUID(), roomId, at: now, player })));
  return true;
}

/**
 * The table did not come together: these players wait again, with their old waiting time. Uses up their
 * start, so doing it twice changes nothing.
 */
export function putBack(q: QuickState, roomId: string, present: string[], absent: string[], now: number): void {
  for (const { player, ...start } of q.starts) {
    const isPresent = present.includes(player.userId);
    if (start.roomId !== roomId || !(isPresent || absent.includes(player.userId))) continue;
    if (!entryOf(q, player.userId)) q.waiting.push({ ...player, seenAt: isPresent ? now : now - QUICK.presentMs });
  }
  q.starts = q.starts.filter((s) => s.roomId !== roomId || ![...present, ...absent].includes(s.player.userId));
}

export function quickStatusFor(q: QuickState, userId: string): QuickStatus | null {
  const entry = entryOf(q, userId);
  const searching = q.waiting.length + q.opening.reduce((n, o) => n + o.players.length, 0);
  return entry ? { waitingSince: entry.since, searching } : null;
}
