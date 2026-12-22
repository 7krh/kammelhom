import type { Socket } from 'socket.io-client';
import type { ClientMatchView, QueueOffer, QueueStatus, RankedResult, Seat } from '@kammelhom/engine';
import { expect, vi } from 'vitest';
import { Sessions } from '../src/auth/sessions.js';
import { Leagues } from '../src/leagues/leagues.js';
import type { RoomManager } from '../src/rooms/RoomManager.js';
import type { RoomContext, RoomMetaPayload } from '../src/rooms/types.js';
import { Accounts, newProfile } from '../src/store/accounts.js';
import type { Db } from '../src/store/db.js';
import { ask, createClient } from './helpers.js';

/** A signed-in player who may play ranked. Returns the session. */
export async function newMember(db: Db, userId: string, played = 3): Promise<string> {
  const methods = [{ method: 'discord' as const, subject: userId, label: userId }];
  const profile = { ...newProfile(userId, `name-of-${userId}`), methods, stats: { played, wins: 0, losses: 0 } };
  await db.write({ put: { ...profile, ttl: undefined } });
  return new Sessions(db, new Accounts(db, new Leagues(db))).start(userId, 'discord');
}

export interface Contestant {
  id: string;
  session: string;
  socket: Socket;
  status: QueueStatus | null;
  offer: QueueOffer | null;
  /** Every other message, newest last. */
  news: [event: string, data: any][];
  start?: { matchId: string; roomId: string; seat: Seat };
  results: RankedResult[];
  view: ClientMatchView | null;
  meta: RoomMetaPayload | null;
}

export async function connectAs(url: string, session: string, id: string): Promise<Contestant> {
  const socket = createClient(url, session);
  const c: Contestant = { id, session, socket, status: null, offer: null, news: [], results: [], view: null, meta: null };
  socket.on('queue:status', (s) => (c.status = s));
  socket.on('queue:offer', (o) => (c.offer = o));
  socket.on('queue:ended', (d) => c.news.push(['queue:ended', d]));
  socket.on('room:replaced', () => c.news.push(['room:replaced', null]));
  socket.on('ranked:start', (d) => (c.start = d));
  socket.on('ranked:result', (r) => c.results.push(r));
  socket.on('game:state', (v) => (c.view = v));
  socket.on('room:meta', (m) => (c.meta = m));
  await new Promise<void>((done, fail) => socket.once('connect', done).once('connect_error', fail));
  return c;
}

/** Four players queue, accept and sit down. Returned by seat. */
export async function playRanked(four: Contestant[]): Promise<Contestant[]> {
  for (const c of four) expect(await ask(c.socket, 'queue:join', {})).toEqual({ ok: true });
  await vi.waitFor(() => four.forEach((c) => expect(c.offer).toBeTruthy()), { timeout: 8000 });
  for (const c of four) {
    expect(await ask(c.socket, 'queue:answer', { offerId: c.offer!.offerId, accept: true })).toEqual({ ok: true });
  }
  await vi.waitFor(() => four.forEach((c) => expect(c.start).toBeTruthy()), { timeout: 8000 });
  for (const c of four) await sit(c);
  return [...four].sort((a, b) => a.start!.seat - b.start!.seat);
}

export async function sit(c: Contestant): Promise<void> {
  const joined = await ask(c.socket, 'room:join', { roomId: c.start!.roomId, rejoin: true });
  expect(joined).toMatchObject({ ok: true, seat: c.start!.seat });
}

/** Jumps to the end of the last round. */
export function finishNow(rooms: RoomManager, ctx: RoomContext, us: number, them: number): void {
  Object.assign(ctx.state, { phase: 'round_over', scoreUs: us, scoreThem: them });
  rooms.turns.nextRound(ctx);
}
