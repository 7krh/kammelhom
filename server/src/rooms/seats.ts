import { faceOf, pickCharacter, type BotLevel, type Character, type Seat, type SeatPlayer } from '@kammelhom/engine';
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

/** A computer player with a character, about as good as the others at the table. */
export function makeCharacter(seat: Seat, table: readonly SeatPlayer[], near?: BotLevel): SeatPlayer {
  const others = table.filter((p) => p.seat !== seat);
  const levels = others.flatMap((p) => (p.isBot && p.level ? [p.level] : []));
  const oneOf = (list: number[]) => list[Math.floor(Math.random() * list.length)];
  const usual = levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : oneOf([1, 2, 2, 3, 3, 3, 4]);
  // Leaning to the middle, so a table is mixed and not all legends
  const level = (near ?? Math.round(usual + (3 - usual) / 4)) + oneOf([-1, 0, 0, 1]);
  return seatCharacter(seat, pickCharacter(Math.min(5, Math.max(1, level)) as BotLevel, others.map((p) => p.name)));
}

export const seatCharacter = (seat: Seat, character: Character): SeatPlayer => ({
  ...makeBot(seat),
  name: character.name,
  avatarUrl: faceOf(character),
  level: character.level,
  style: character.style,
});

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
