import type { Seat, SeatPlayer } from '@kammelhom/engine';
import { VALID_VOICE_ACTORS, type VoiceActorId } from '../store/accounts.js';
import type { RoomContext } from './types.js';

export const SEATS: readonly Seat[] = [0, 1, 2, 3];

export function makeBot(seat: Seat, voiceActor?: VoiceActorId): SeatPlayer {
  return {
    seat,
    id: `bot-${seat}`,
    name: `كمبيوتر ${seat + 1}`,
    voiceActor: voiceActor ?? VALID_VOICE_ACTORS[seat % VALID_VOICE_ACTORS.length],
    isBot: true,
    connected: true,
  };
}

export const makeOpenSeat = (seat: Seat): SeatPlayer => ({ ...makeBot(seat), open: true });

export const openSeats = (ctx: RoomContext): Seat[] => SEATS.filter((s) => ctx.state.players[s].open);

/** Someone keeps a seat, but is not connected. */
export const hasAway = (ctx: RoomContext): boolean =>
  SEATS.some((s) => !ctx.state.players[s].isBot && !ctx.socketBySeat[s]);

export const hostSeatOf = (ctx: RoomContext): Seat | null =>
  ctx.hostId === null ? null : (seatOfUser(ctx, ctx.hostId) ?? null);

/** Call after someone sat down or left: a friendly table has a host while someone is there. */
export function keepHost(ctx: RoomContext): void {
  if (ctx.quick || ctx.contest?.kind === 'ranked' || hostSeatOf(ctx) !== null) return;
  const next = SEATS.map((s) => ctx.state.players[s]).find((p) => !p.isBot && p.connected);
  ctx.hostId = next?.id ?? null;
  if (next) [ctx.hostName, ctx.hostAvatarUrl] = [next.name, next.avatarUrl];
}

export function ensureDistinctBotVoices(ctx: RoomContext): void {
  const used = new Set<string>();
  for (const s of [0, 1, 2, 3] as Seat[]) {
    const p = ctx.state.players[s];
    if (!p.isBot && p.voiceActor) {
      used.add(p.voiceActor);
    }
  }
  const available = VALID_VOICE_ACTORS.filter((v) => !used.has(v));
  let cursor = 0;
  for (const s of [0, 1, 2, 3] as Seat[]) {
    const p = ctx.state.players[s];
    if (p.isBot) {
      const chosen = available[cursor % available.length] ?? VALID_VOICE_ACTORS[s];
      p.voiceActor = chosen;
      cursor += 1;
    }
  }
}

export const seatOfUser = (ctx: RoomContext, userId: string): Seat | undefined =>
  SEATS.find((s) => !ctx.state.players[s].isBot && ctx.state.players[s].id === userId);

export function humansBySeat(ctx: RoomContext): Partial<Record<Seat, string>> {
  const humans = SEATS.map((s) => ctx.state.players[s]).filter((p) => !p.isBot);
  return Object.fromEntries(humans.map((p) => [p.seat, p.id]));
}

export function countHumanPlayers(ctx: RoomContext): number {
  let count = 0;
  for (const s of [0, 1, 2, 3] as Seat[]) {
    if (!ctx.state.players[s].isBot) count += 1;
  }
  return count;
}
