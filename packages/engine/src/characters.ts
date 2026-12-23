import type { BotLevel, BotStyle, SeatPlayer } from './types.js';
import type { BotMind } from './bot.js';

/** A computer player with a name and a face. The table always marks it as a computer. */
export interface Character extends BotMind {
  /** Also the name of the drawing in `assets/faces`. */
  id: string;
  name: string;
  nameEn: string;
}

type Row = [id: string, name: string, nameEn: string, style: BotStyle];

/** By level. The drawings come from `scripts/draw-faces.mjs`. */
const ROWS: Record<BotLevel, Row[]> = {
  1: [
    ['rayan', 'ريّان', 'Rayan', 'bold'],
    ['salloum', 'سلّوم', 'Salloum', 'calm'],
    ['nawaf', 'نوّاف', 'Nawaf', 'balanced'],
    ['hammoudi', 'حمّودي', 'Hammoudi', 'bold'],
    ['azzouz', 'عزّوز', 'Azzouz', 'calm'],
    ['little-badr', 'بدر الصغير', 'Little Badr', 'bold'],
    ['the-guest', 'الضيف', 'The Guest', 'balanced'],
    ['sleepy', 'النايم', 'Sleepy', 'bold'],
    ['daydreamer', 'السرحان', 'Daydreamer', 'balanced'],
    ['lulwa', 'لولوة', 'Lulwa', 'calm'],
    ['joud', 'جود', 'Joud', 'balanced'],
    ['reem', 'ريم', 'Reem', 'bold'],
    ['dana', 'دانة', 'Dana', 'calm'],
    ['shoug', 'شوق', 'Shoug', 'balanced'],
    ['umm-hala', 'أم الحلا', 'Umm Hala', 'calm'],
    ['mishal', 'مشعل', 'Mishal', 'balanced'],
    ['zayoud', 'زيّود', 'Zayoud', 'bold'],
  ],
  2: [
    ['abu-rayan', 'أبو ريان', 'Abu Rayan', 'calm'],
    ['abu-sanad', 'أبو سند', 'Abu Sanad', 'bold'],
    ['bu-ali', 'بو علي', 'Bu Ali', 'balanced'],
    ['majed', 'ماجد', 'Majed', 'calm'],
    ['sami', 'سامي', 'Sami', 'balanced'],
    ['hani', 'هاني', 'Hani', 'bold'],
    ['talal', 'طلال', 'Talal', 'calm'],
    ['ammar', 'عمّار', 'Ammar', 'calm'],
    ['mazen', 'مازن', 'Mazen', 'balanced'],
    ['basem', 'باسم', 'Basem', 'calm'],
    ['rakan', 'راكان', 'Rakan', 'balanced'],
    ['tea-guy', 'راعي الشاهي', 'Tea Guy', 'calm'],
    ['coffee-guy', 'راعي القهوة', 'Coffee Guy', 'balanced'],
    ['abu-kashta', 'أبو كشتة', 'Abu Kashta', 'bold'],
    ['the-neighbour', 'جار الرضا', 'The Neighbour', 'calm'],
    ['neighbourhood-kid', 'ولد الحارة', 'Neighbourhood Kid', 'balanced'],
    ['noura', 'نورة', 'Noura', 'bold'],
    ['sara', 'سارة', 'Sara', 'calm'],
    ['hind', 'هند', 'Hind', 'balanced'],
    ['lama', 'لمى', 'Lama', 'bold'],
    ['manal', 'منال', 'Manal', 'balanced'],
    ['alanoud', 'العنود', 'Alanoud', 'calm'],
    ['umm-rayan', 'أم ريان', 'Umm Rayan', 'balanced'],
  ],
  3: [
    ['abu-fahad', 'أبو فهد', 'Abu Fahad', 'balanced'],
    ['abu-khalid', 'أبو خالد', 'Abu Khalid', 'bold'],
    ['abu-nasser', 'أبو ناصر', 'Abu Nasser', 'balanced'],
    ['abu-rashid', 'أبو راشد', 'Abu Rashid', 'bold'],
    ['abu-omar', 'أبو عمر', 'Abu Omar', 'balanced'],
    ['abu-zaid', 'أبو زيد', 'Abu Zaid', 'calm'],
    ['bu-hamad', 'بو حمد', 'Bu Hamad', 'bold'],
    ['uncle-salem', 'العم سالم', 'Uncle Salem', 'balanced'],
    ['uncle-eid', 'الخال عيد', 'Uncle Eid', 'balanced'],
    ['faris', 'فارس', 'Faris', 'bold'],
    ['saif', 'سيف', 'Saif', 'calm'],
    ['mubarak', 'مبارك', 'Mubarak', 'bold'],
    ['jaber', 'جابر', 'Jaber', 'calm'],
    ['kareem', 'كريم', 'Kareem', 'bold'],
    ['bandar', 'بندر', 'Bandar', 'bold'],
    ['the-captain', 'الكابتن', 'The Captain', 'calm'],
    ['the-engineer', 'المهندس', 'The Engineer', 'balanced'],
    ['the-teacher', 'الأستاذ', 'The Teacher', 'bold'],
    ['cafe-owner', 'راعي المقهى', 'Cafe Owner', 'balanced'],
    ['night-owl', 'سهران', 'Night Owl', 'bold'],
    ['abu-dihka', 'أبو ضحكة', 'Abu Dihka', 'calm'],
    ['umm-fahad', 'أم فهد', 'Umm Fahad', 'balanced'],
    ['umm-khalid', 'أم خالد', 'Umm Khalid', 'bold'],
    ['haifa', 'هيفاء', 'Haifa', 'bold'],
    ['maha', 'مها', 'Maha', 'calm'],
    ['budoor', 'بدور', 'Budoor', 'balanced'],
    ['aljohara', 'الجوهرة', 'Aljohara', 'bold'],
    ['hessa', 'حصة', 'Hessa', 'balanced'],
    ['lady-engineer', 'المهندسة', 'Lady Engineer', 'bold'],
    ['lady-doctor', 'الدكتورة', 'Lady Doctor', 'calm'],
  ],
  4: [
    ['abu-sultan', 'أبو سلطان', 'Abu Sultan', 'bold'],
    ['abu-miteb', 'أبو متعب', 'Abu Miteb', 'calm'],
    ['abu-bandar', 'أبو بندر', 'Abu Bandar', 'balanced'],
    ['abu-theeb', 'أبو ذيب', 'Abu Theeb', 'balanced'],
    ['uncle-nasser', 'العم ناصر', 'Uncle Nasser', 'bold'],
    ['uncle-rashid', 'الخال راشد', 'Uncle Rashid', 'balanced'],
    ['the-falcon', 'الصقر', 'The Falcon', 'bold'],
    ['the-wolf', 'الذيب', 'The Wolf', 'calm'],
    ['the-fox', 'الثعلب', 'The Fox', 'bold'],
    ['the-expert', 'الحريف', 'The Expert', 'calm'],
    ['the-counter', 'الحاسب', 'The Counter', 'bold'],
    ['the-skipper', 'النوخذة', 'The Skipper', 'balanced'],
    ['the-sharpshooter', 'القنّاص', 'The Sharpshooter', 'bold'],
    ['the-veteran', 'المخضرم', 'The Veteran', 'calm'],
    ['hokm-master', 'راعي الحكم', 'Hokm Master', 'bold'],
    ['sun-master', 'راعي الصن', 'Sun Master', 'calm'],
    ['umm-sultan', 'أم سلطان', 'Umm Sultan', 'balanced'],
    ['umm-miteb', 'أم متعب', 'Umm Miteb', 'bold'],
    ['lady-expert', 'الحريفة', 'Lady Expert', 'calm'],
    ['shihana', 'شيهانة', 'Shihana', 'balanced'],
  ],
  5: [
    ['sheikh-of-baloot', 'شيخ البلوت', 'Sheikh of Baloot', 'calm'],
    ['the-legend', 'الأسطورة', 'The Legend', 'balanced'],
    ['the-colonel', 'العقيد', 'The Colonel', 'calm'],
    ['the-general', 'الجنرال', 'The General', 'balanced'],
    ['the-boss', 'الزعيم', 'The Boss', 'calm'],
    ['card-lord', 'سيد الورق', 'Card Lord', 'balanced'],
    ['grandpa-hamoud', 'الجد حمود', 'Grandpa Hamoud', 'balanced'],
    ['the-queen', 'الملكة', 'The Queen', 'bold'],
    ['grandma-noura', 'الجدة نورة', 'Grandma Noura', 'calm'],
    ['eagle-eyes', 'زرقاء اليمامة', 'Eagle Eyes', 'bold'],
  ],
};

export const CHARACTERS: readonly Character[] = ([1, 2, 3, 4, 5] as BotLevel[]).flatMap((level) =>
  ROWS[level].map(([id, name, nameEn, style]) => ({ id, name, nameEn, level, style }))
);

const BY_NAME = new Map(CHARACTERS.map((c) => [c.name, c]));
export const characterNamed = (name: string): Character | undefined => BY_NAME.get(name);

export const faceOf = (character: Character): string => `/assets/faces/${character.id}.svg`;

/** One that is not at the table yet, as close to `level` as there is. */
export function pickCharacter(level: BotLevel, taken: string[], rng: () => number = Math.random): Character {
  const free = CHARACTERS.filter((c) => !taken.includes(c.name));
  const nearest = Math.min(...free.map((c) => Math.abs(c.level - level)));
  const choice = free.filter((c) => Math.abs(c.level - level) === nearest);
  return choice[Math.floor(rng() * choice.length)];
}

/** How a seat thinks. Undefined for a stand-in, who plays steadily. */
export const mindOf = (player: SeatPlayer): BotMind | undefined =>
  player.isBot && player.level ? { level: player.level, style: player.style ?? 'balanced' } : undefined;
