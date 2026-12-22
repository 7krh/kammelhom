import type { Seat, SeatPlayer } from '@kammelhom/engine';
import { VALID_VOICE_ACTORS, type VoiceActorId } from '../store/accountStore.js';
import type { RoomContext } from './types.js';

export const SEATS: readonly Seat[] = [0, 1, 2, 3];

const BOT_NAMES = ['أبو فهد', 'سلمان', 'أبو سعد', 'خالد'];

export function makeBot(seat: Seat, voiceActor?: VoiceActorId): SeatPlayer {
  return {
    seat,
    id: `bot-${seat}`,
    name: BOT_NAMES[seat],
    voiceActor: voiceActor ?? VALID_VOICE_ACTORS[seat % VALID_VOICE_ACTORS.length],
    isBot: true,
    connected: true,
  };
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

export function countHumanPlayers(ctx: RoomContext): number {
  let count = 0;
  for (const s of [0, 1, 2, 3] as Seat[]) {
    if (!ctx.state.players[s].isBot) count += 1;
  }
  return count;
}
