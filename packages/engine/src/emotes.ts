export interface Emote {
  id: string;
  text: string;
  /** Drawn in client/public/assets/emotes. */
  picture: string;
  sound: 'cheer' | 'fire' | 'laugh' | 'wow' | 'sad' | 'grumble' | 'think' | 'hurry' | 'coffee' | 'love' | 'win' | 'friendly';
}

/** Shown as a picture. */
export const FACE_EMOTES: readonly Emote[] = [
  { id: 'clap', text: 'كفو', picture: 'clap', sound: 'cheer' },
  { id: 'fire', text: 'ولعت', picture: 'fire', sound: 'fire' },
  { id: 'laugh', text: 'ههههه', picture: 'laugh', sound: 'laugh' },
  { id: 'wow', text: 'يا ساتر', picture: 'wow', sound: 'wow' },
  { id: 'sad', text: 'راحت علينا', picture: 'sad', sound: 'sad' },
  { id: 'angry', text: 'لا يا شيخ', picture: 'angry', sound: 'grumble' },
  { id: 'think', text: 'خلني أفكر', picture: 'think', sound: 'think' },
  { id: 'hurry', text: 'عجّل علينا', picture: 'hurry', sound: 'hurry' },
  { id: 'coffee', text: 'تقهوى', picture: 'coffee', sound: 'coffee' },
  { id: 'heart', text: 'حبيبنا', picture: 'heart', sound: 'love' },
  { id: 'crown', text: 'يا ملك', picture: 'crown', sound: 'win' },
  { id: 'shake', text: 'لعب نظيف', picture: 'shake', sound: 'friendly' },
];

/** Shown as words with a small picture. */
export const PHRASE_EMOTES: readonly Emote[] = [
  { id: 'hello', text: 'حياكم الله', picture: 'wave', sound: 'friendly' },
  { id: 'well-played', text: 'الله عليك', picture: 'clap', sound: 'cheer' },
  { id: 'congrats', text: 'مبروك', picture: 'party', sound: 'win' },
  { id: 'good-hands', text: 'تسلم يمينك', picture: 'heart', sound: 'cheer' },
  { id: 'lucky', text: 'حظك اليوم', picture: 'laugh', sound: 'laugh' },
  { id: 'hard-luck', text: 'خيرها بغيرها', picture: 'shake', sound: 'friendly' },
  { id: 'no-rush', text: 'لا تستعجل', picture: 'coffee', sound: 'think' },
  { id: 'sorry', text: 'معليش', picture: 'sad', sound: 'sad' },
  { id: 'good-game', text: 'صكة حلوة', picture: 'shake', sound: 'friendly' },
  { id: 'one-more', text: 'صكة ثانية؟', picture: 'fire', sound: 'fire' },
];

/** The server accepts only these, so nobody can fake a game call. */
export const EMOTES: readonly Emote[] = [...FACE_EMOTES, ...PHRASE_EMOTES];

/** What pages from before the pictures send. Can go once nobody has one open. */
const OLD_TEXTS: Record<string, string> = {
  'كفو! 👏': 'clap',
  'الله عليك 🔥': 'well-played',
  'ارم! ⏱️': 'hurry',
  'لا تستعجل': 'no-rush',
  'حظك 😂': 'lucky',
  'مبروك 🎉': 'congrats',
  'يا ساتر 😅': 'wow',
  'ولعّت! ☕': 'coffee',
  'ولعّت! 🔥': 'fire',
};

/** An emote by its id, or by the text an old page sends. */
export const emoteOf = (sent: unknown): Emote | undefined =>
  typeof sent === 'string'
    ? EMOTES.find((e) => e.id === sent || (Object.hasOwn(OLD_TEXTS, sent) && e.id === OLD_TEXTS[sent]))
    : undefined;
