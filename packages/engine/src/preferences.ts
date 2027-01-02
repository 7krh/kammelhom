/** What a player can set for themselves. Saved with the account, so it is the same on every device. */
export interface TablePreferences {
  /** Loudness from 0 to 100, on top of the switches for effects and voices. */
  masterVolume: number;
  effectsVolume: number;
  voiceVolume: number;
  /** Emotes, chat and other players' signals. */
  socialVolume: number;
  buttonVolume: number;
  /** A sound when it is my turn, and one when my time runs out. */
  turnAlert: boolean;
  vibration: boolean;
  showEmotes: boolean;
  /** Chat messages appear beside the player who wrote them. */
  showChat: boolean;
  /** `calm`: cards still move, but without big effects. */
  motion: 'full' | 'calm';
  /** Taps it takes to play a card. */
  cardTaps: 1 | 2;
  /** What everything is made of: smooth cloth and wood, or the camp in the desert. Only the player sees their own choices. */
  look: 'clean' | 'camp';
  /** Who stands on J, Q and K, and the aces. */
  cardFaces: 'classic' | 'camp';
  cardBack: 'black' | 'red';
  rug: 'red' | 'green' | 'blue' | 'black';
}

export const DEFAULT_TABLE_PREFERENCES: TablePreferences = {
  masterVolume: 100,
  effectsVolume: 100,
  voiceVolume: 100,
  socialVolume: 100,
  buttonVolume: 100,
  turnAlert: true,
  vibration: true,
  showEmotes: true,
  showChat: true,
  motion: 'full',
  cardTaps: 2,
  look: 'clean',
  cardFaces: 'classic',
  cardBack: 'black',
  rug: 'red',
};

const CHOICES: { [K in 'motion' | 'cardTaps' | 'look' | 'cardFaces' | 'cardBack' | 'rug']: readonly TablePreferences[K][] } = {
  motion: ['full', 'calm'],
  cardTaps: [1, 2],
  look: ['clean', 'camp'],
  cardFaces: ['classic', 'camp'],
  cardBack: ['black', 'red'],
  rug: ['red', 'green', 'blue', 'black'],
};

/** Keeps only what is valid. */
export function validTablePreferences(patch: Record<string, unknown>): Partial<TablePreferences> {
  const isValid = (key: string, value: unknown): boolean => {
    if (key in CHOICES) return (CHOICES[key as keyof typeof CHOICES] as readonly unknown[]).includes(value);
    if (typeof DEFAULT_TABLE_PREFERENCES[key as keyof TablePreferences] === 'boolean') return typeof value === 'boolean';
    return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 100;
  };
  const known = Object.keys(DEFAULT_TABLE_PREFERENCES).filter((key) => key in patch && isValid(key, patch[key]));
  return Object.fromEntries(known.map((key) => [key, patch[key]]));
}
