import { randomUUID } from 'node:crypto';
import { QUICK_FILL_MS, type QuickStatus } from '@kammelhom/engine';
import { newMatchId } from './matches.js';
import { QUICK_START, winChance, type Skill } from './rating.js';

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
  skill?: Skill;
  /** How long this player waits for people, as a part of `QUICK.fillMs`. See `patience`. */
  patience?: number;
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

/** A running match where a computer would give its seat to a person now. */
export interface OpenTable {
  roomId: string;
  /** How strong the people there are. */
  mu: number;
  /** Accounts that sit there or left. */
  closedTo: string[];
}

export const QUICK = {
  /** How far apart players may be at first, and how much more every second. After `fillMs` it does not matter. */
  range: 250,
  rangePerSec: 40,
  /** After this long computers take the seats that are still empty. */
  fillMs: QUICK_FILL_MS,
  /** Whoever searches alone this long may get a seat in a running match. */
  aloneMs: 2000,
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
  if (known) Object.assign(known, { ...entry, since: known.since, patience: known.patience });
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

/** Nobody waits any more. Returns who did. Tables that are being made go on. */
export function endQuickSearch(q: QuickState): string[] {
  const ended = q.waiting.map((p) => p.userId);
  q.waiting = [];
  return ended;
}

export const searchingIn = (q: QuickState): number => q.waiting.length + q.opening.reduce((n, o) => n + o.players.length, 0);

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

export const skillOf = (p: QuickEntry): Skill => p.skill ?? QUICK_START;

const fillAfter = (p: QuickEntry): number => QUICK.fillMs * (p.patience ?? 1);
const isLate = (p: QuickEntry, now: number): boolean => now - p.since >= fillAfter(p);
const rangeOf = (p: QuickEntry, now: number): number =>
  isLate(p, now) ? Infinity : QUICK.range + (QUICK.rangePerSec * (now - p.since)) / 1000;

/** Those who are there and wait, longest wait first. */
const readyIn = (q: QuickState, now: number): QuickEntry[] =>
  q.waiting.filter((p) => now - p.seenAt < QUICK.presentMs).sort((a, b) => a.since - b.since);

/** Partners sit opposite each other: of the three ways to pair four players, the most even one. */
function evenTeams([a, b, c, d]: QuickEntry[]): QuickEntry[] {
  const lead = ([p, q, r, s]: QuickEntry[]) =>
    Math.abs(winChance([skillOf(p), skillOf(r)], [skillOf(q), skillOf(s)]) - 0.5);
  return [[a, b, c, d], [a, b, d, c], [a, c, b, d]].reduce((x, y) => (lead(y) < lead(x) - 0.001 ? y : x));
}

/** Takes the next table out of `ready`, longest wait first. Null: nobody has a table yet. */
function nextTable(ready: QuickEntry[], now: number): QuickEntry[] | null {
  for (const first of ready) {
    const gap = (p: QuickEntry) => Math.abs(skillOf(p).mu - skillOf(first).mu);
    const range = rangeOf(first, now);
    const others = ready.filter((p) => p !== first && gap(p) <= range).sort((a, b) => gap(a) - gap(b)).slice(0, 3);
    if (others.length < 3 && !isLate(first, now)) continue;
    const table = [first, ...others];
    for (const p of table) ready.splice(ready.indexOf(p), 1);
    return table.length === 4 ? evenTeams(table) : table;
  }
  return null;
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
  const ready = readyIn(q, now);
  for (let players; (players = nextTable(ready, now)); ) made.push({ roomId: quickRoomId(now), at: now, players });
  q.opening.push(...made);
  q.waiting = q.waiting.filter((p) => !made.some((o) => o.players.includes(p)));
  return made;
}

/**
 * Sends whoever searches alone to the running match nearest to their strength. Several players get a new table
 * together, and so does one who waited long enough. If the seat is taken by then, they wait again.
 * Returns how long they had waited.
 */
export function joinRunning(q: QuickState, tables: OpenTable[], now: number): number | null {
  const [player, ...others] = readyIn(q, now);
  if (!player || others.length > 0 || now - player.since < QUICK.aloneMs || isLate(player, now)) return null;
  const gap = (t: OpenTable) => Math.abs(t.mu - skillOf(player).mu);
  const [table] = tables
    .filter((t) => !t.closedTo.includes(player.userId) && gap(t) <= rangeOf(player, now))
    .sort((a, b) => gap(a) - gap(b));
  if (!table) return null;
  q.waiting = q.waiting.filter((p) => p !== player);
  q.starts.push({ id: randomUUID(), roomId: table.roomId, at: now, player });
  return now - player.since;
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
  return entry ? { waitingSince: entry.since, searching: searchingIn(q), fillMs: Math.round(fillAfter(entry)) } : null;
}
