import type { Seat } from '@kammelhom/engine';

/**
 * Voice slots a player can pick: 27 clips each under `audio/voices/<name>/`.
 * Clips are not in the repository; record your own with `npm run voices`.
 */
export const BALOOT_VOICE_ACTORS = [
  'voice-1',
  'voice-2',
  'voice-3',
  'voice-4',
  'voice-5',
  'voice-6',
  'voice-7',
  'voice-8',
] as const;

export type VoiceActorId = (typeof BALOOT_VOICE_ACTORS)[number];

/** The 27 calls each voice has. */
export const BALOOT_VOICE_CLIPS = [
  '50',
  '100',
  '400',
  'ashkal',
  'awal',
  'baloot',
  'beforeyou',
  'clubs',
  'diamonds',
  'double',
  'ekkah',
  'four',
  'hearts',
  'hokom',
  'hokom2',
  'hokomclose',
  'hokomopen',
  'pass',
  'qahwa',
  'sira',
  'spades',
  'sun',
  'thany',
  'triple',
  'turntosun',
  'wala',
  'waraq',
] as const;

export type VoiceClipName = (typeof BALOOT_VOICE_CLIPS)[number];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically assigns 4 different voices (one per seat 0..3) at match start.
 * Each seat keeps its assigned actor for the ENTIRE match — never mixing actors per seat.
 */
export function assignMatchVoiceActors(matchSeed: string): Record<Seat, VoiceActorId> {
  const pool: VoiceActorId[] = [...BALOOT_VOICE_ACTORS];
  let state = hashString(matchSeed || 'kammelhom-default');

  for (let i = pool.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return {
    0: pool[0],
    1: pool[1],
    2: pool[2],
    3: pool[3],
  };
}

/** Bump when clips are re-recorded: browsers keep /assets/* for a year. */
const VOICE_SET = 2;

export function getVoiceClipUrl(actorId: VoiceActorId, clip: VoiceClipName): string {
  return `assets/audio/voices/${actorId}/${clip}.m4a?v=${VOICE_SET}`;
}
