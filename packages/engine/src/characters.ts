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
    ['fayyoud', 'فيّوض', 'Fayyoud', 'balanced'],
    ['little-badr', 'بدر الصغير', 'Little Badr', 'bold'],
    ['abu-shabab', 'أبو الشباب', 'Abu Shabab', 'calm'],
    ['the-guest', 'الضيف', 'The Guest', 'balanced'],
    ['sleepy', 'النايم', 'Sleepy', 'bold'],
    ['in-a-hurry', 'المستعجل', 'In a Hurry', 'calm'],
    ['daydreamer', 'السرحان', 'Daydreamer', 'balanced'],
    ['first-timer', 'جديد عليها', 'First Timer', 'bold'],
    ['lulwa', 'لولوة', 'Lulwa', 'calm'],
    ['joud', 'جود', 'Joud', 'balanced'],
    ['reem', 'ريم', 'Reem', 'bold'],
    ['dana', 'دانة', 'Dana', 'calm'],
    ['shoug', 'شوق', 'Shoug', 'balanced'],
    ['ghala', 'غلا', 'Ghala', 'bold'],
    ['umm-hala', 'أم الحلا', 'Umm Hala', 'calm'],
    ['mishal', 'مشعل', 'Mishal', 'balanced'],
    ['turki', 'تركي', 'Turki', 'bold'],
    ['yazeed', 'يزيد', 'Yazeed', 'calm'],
    ['waleed', 'وليد', 'Waleed', 'balanced'],
    ['zayoud', 'زيّود', 'Zayoud', 'bold'],
  ],
  2: [
    ['abu-rayan', 'أبو ريان', 'Abu Rayan', 'calm'],
    ['abu-yazan', 'أبو يزن', 'Abu Yazan', 'balanced'],
    ['abu-sanad', 'أبو سند', 'Abu Sanad', 'bold'],
    ['abu-tala', 'أبو تالا', 'Abu Tala', 'calm'],
    ['bu-ali', 'بو علي', 'Bu Ali', 'balanced'],
    ['bu-jasim', 'بو جاسم', 'Bu Jasim', 'bold'],
    ['majed', 'ماجد', 'Majed', 'calm'],
    ['sami', 'سامي', 'Sami', 'balanced'],
    ['hani', 'هاني', 'Hani', 'bold'],
    ['talal', 'طلال', 'Talal', 'calm'],
    ['ziyad', 'زياد', 'Ziyad', 'balanced'],
    ['raed', 'رائد', 'Raed', 'bold'],
    ['ammar', 'عمّار', 'Ammar', 'calm'],
    ['mazen', 'مازن', 'Mazen', 'balanced'],
    ['ayman', 'أيمن', 'Ayman', 'bold'],
    ['basem', 'باسم', 'Basem', 'calm'],
    ['rakan', 'راكان', 'Rakan', 'balanced'],
    ['muhannad', 'مهنّد', 'Muhannad', 'bold'],
    ['tea-guy', 'راعي الشاهي', 'Tea Guy', 'calm'],
    ['coffee-guy', 'راعي القهوة', 'Coffee Guy', 'balanced'],
    ['abu-kashta', 'أبو كشتة', 'Abu Kashta', 'bold'],
    ['the-neighbour', 'جار الرضا', 'The Neighbour', 'calm'],
    ['neighbourhood-kid', 'ولد الحارة', 'Neighbourhood Kid', 'balanced'],
    ['noura', 'نورة', 'Noura', 'bold'],
    ['sara', 'سارة', 'Sara', 'calm'],
    ['hind', 'هند', 'Hind', 'balanced'],
    ['lama', 'لمى', 'Lama', 'bold'],
    ['amal', 'أمل', 'Amal', 'calm'],
    ['manal', 'منال', 'Manal', 'balanced'],
    ['wijdan', 'وجدان', 'Wijdan', 'bold'],
    ['alanoud', 'العنود', 'Alanoud', 'calm'],
    ['umm-rayan', 'أم ريان', 'Umm Rayan', 'balanced'],
    ['umm-yazan', 'أم يزن', 'Umm Yazan', 'bold'],
    ['saqr', 'صقر', 'Saqr', 'calm'],
    ['hattan', 'هتّان', 'Hattan', 'balanced'],
  ],
  3: [
    ['abu-fahad', 'أبو فهد', 'Abu Fahad', 'balanced'],
    ['abu-khalid', 'أبو خالد', 'Abu Khalid', 'bold'],
    ['abu-saad', 'أبو سعد', 'Abu Saad', 'calm'],
    ['abu-nasser', 'أبو ناصر', 'Abu Nasser', 'balanced'],
    ['abu-rashid', 'أبو راشد', 'Abu Rashid', 'bold'],
    ['abu-mishari', 'أبو مشاري', 'Abu Mishari', 'calm'],
    ['abu-omar', 'أبو عمر', 'Abu Omar', 'balanced'],
    ['abu-tariq', 'أبو طارق', 'Abu Tariq', 'bold'],
    ['abu-zaid', 'أبو زيد', 'Abu Zaid', 'calm'],
    ['abu-naif', 'أبو نايف', 'Abu Naif', 'balanced'],
    ['bu-hamad', 'بو حمد', 'Bu Hamad', 'bold'],
    ['bu-nasser', 'بو ناصر', 'Bu Nasser', 'calm'],
    ['uncle-salem', 'العم سالم', 'Uncle Salem', 'balanced'],
    ['uncle-saleh', 'العم صالح', 'Uncle Saleh', 'bold'],
    ['uncle-hamad', 'العم حمد', 'Uncle Hamad', 'calm'],
    ['uncle-eid', 'الخال عيد', 'Uncle Eid', 'balanced'],
    ['faris', 'فارس', 'Faris', 'bold'],
    ['saif', 'سيف', 'Saif', 'calm'],
    ['ghanim', 'غانم', 'Ghanim', 'balanced'],
    ['mubarak', 'مبارك', 'Mubarak', 'bold'],
    ['jaber', 'جابر', 'Jaber', 'calm'],
    ['adel', 'عادل', 'Adel', 'balanced'],
    ['kareem', 'كريم', 'Kareem', 'bold'],
    ['hatem', 'حاتم', 'Hatem', 'calm'],
    ['nader', 'نادر', 'Nader', 'balanced'],
    ['bandar', 'بندر', 'Bandar', 'bold'],
    ['the-captain', 'الكابتن', 'The Captain', 'calm'],
    ['the-engineer', 'المهندس', 'The Engineer', 'balanced'],
    ['the-teacher', 'الأستاذ', 'The Teacher', 'bold'],
    ['the-sailor', 'البحّار', 'The Sailor', 'calm'],
    ['cafe-owner', 'راعي المقهى', 'Cafe Owner', 'balanced'],
    ['night-owl', 'سهران', 'Night Owl', 'bold'],
    ['abu-dihka', 'أبو ضحكة', 'Abu Dihka', 'calm'],
    ['umm-fahad', 'أم فهد', 'Umm Fahad', 'balanced'],
    ['umm-khalid', 'أم خالد', 'Umm Khalid', 'bold'],
    ['umm-saad', 'أم سعد', 'Umm Saad', 'calm'],
    ['umm-rashid', 'أم راشد', 'Umm Rashid', 'balanced'],
    ['haifa', 'هيفاء', 'Haifa', 'bold'],
    ['maha', 'مها', 'Maha', 'calm'],
    ['budoor', 'بدور', 'Budoor', 'balanced'],
    ['aljohara', 'الجوهرة', 'Aljohara', 'bold'],
    ['moudi', 'موضي', 'Moudi', 'calm'],
    ['hessa', 'حصة', 'Hessa', 'balanced'],
    ['lady-engineer', 'المهندسة', 'Lady Engineer', 'bold'],
    ['lady-doctor', 'الدكتورة', 'Lady Doctor', 'calm'],
  ],
  4: [
    ['abu-sultan', 'أبو سلطان', 'Abu Sultan', 'bold'],
    ['abu-miteb', 'أبو متعب', 'Abu Miteb', 'calm'],
    ['abu-bandar', 'أبو بندر', 'Abu Bandar', 'balanced'],
    ['abu-ghazi', 'أبو غازي', 'Abu Ghazi', 'bold'],
    ['abu-saqr', 'أبو صقر', 'Abu Saqr', 'calm'],
    ['abu-theeb', 'أبو ذيب', 'Abu Theeb', 'balanced'],
    ['uncle-nasser', 'العم ناصر', 'Uncle Nasser', 'bold'],
    ['uncle-mubarak', 'العم مبارك', 'Uncle Mubarak', 'calm'],
    ['uncle-rashid', 'الخال راشد', 'Uncle Rashid', 'balanced'],
    ['the-falcon', 'الصقر', 'The Falcon', 'bold'],
    ['the-wolf', 'الذيب', 'The Wolf', 'calm'],
    ['the-hawk', 'الشاهين', 'The Hawk', 'balanced'],
    ['the-fox', 'الثعلب', 'The Fox', 'bold'],
    ['the-expert', 'الحريف', 'The Expert', 'calm'],
    ['the-quiet-one', 'الهادي', 'The Quiet One', 'balanced'],
    ['the-counter', 'الحاسب', 'The Counter', 'bold'],
    ['card-counter', 'العدّاد', 'Card Counter', 'calm'],
    ['the-skipper', 'النوخذة', 'The Skipper', 'balanced'],
    ['the-sharpshooter', 'القنّاص', 'The Sharpshooter', 'bold'],
    ['the-veteran', 'المخضرم', 'The Veteran', 'calm'],
    ['the-maestro', 'المايسترو', 'The Maestro', 'balanced'],
    ['hokm-master', 'راعي الحكم', 'Hokm Master', 'bold'],
    ['sun-master', 'راعي الصن', 'Sun Master', 'calm'],
    ['umm-sultan', 'أم سلطان', 'Umm Sultan', 'balanced'],
    ['umm-miteb', 'أم متعب', 'Umm Miteb', 'bold'],
    ['umm-ghazi', 'أم غازي', 'Umm Ghazi', 'calm'],
    ['the-she-wolf', 'الذيبة', 'The She-Wolf', 'balanced'],
    ['the-oryx', 'المها', 'The Oryx', 'bold'],
    ['lady-expert', 'الحريفة', 'Lady Expert', 'calm'],
    ['shihana', 'شيهانة', 'Shihana', 'balanced'],
  ],
  5: [
    ['sheikh-of-baloot', 'شيخ البلوت', 'Sheikh of Baloot', 'calm'],
    ['the-legend', 'الأسطورة', 'The Legend', 'balanced'],
    ['the-mastermind', 'الداهية', 'The Mastermind', 'bold'],
    ['the-colonel', 'العقيد', 'The Colonel', 'calm'],
    ['the-general', 'الجنرال', 'The General', 'balanced'],
    ['the-emperor', 'الإمبراطور', 'The Emperor', 'bold'],
    ['the-boss', 'الزعيم', 'The Boss', 'calm'],
    ['card-lord', 'سيد الورق', 'Card Lord', 'balanced'],
    ['the-ghost', 'الشبح', 'The Ghost', 'bold'],
    ['uncle-abu-salem', 'العم أبو سالم', 'Uncle Abu Salem', 'calm'],
    ['grandpa-hamoud', 'الجد حمود', 'Grandpa Hamoud', 'balanced'],
    ['the-queen', 'الملكة', 'The Queen', 'bold'],
    ['grandma-noura', 'الجدة نورة', 'Grandma Noura', 'calm'],
    ['everyones-mum', 'أم الجميع', "Everyone's Mum", 'balanced'],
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
