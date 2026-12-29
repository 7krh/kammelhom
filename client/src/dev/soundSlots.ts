/**
 * Choices offered in the sound lab, built from the CC0 recordings in tools/audio/packs.
 * A sound is a list of [file, start second, speed, volume]; speed also moves the pitch.
 * With `crop`, only that many ms before and after the recording's hit are used.
 * With `tone`, low and high frequencies are cut; a low cut of 0 only rounds off the top.
 */
export type Layer = [file: string, at: number, speed: number, volume: number, crop?: [before: number, after: number], tone?: [lowCut: number, highCut: number]];
export type Recipe = Layer[];
export interface SoundSlot {
  id: string;
  label: string;
  /** Game files this slot fills (public/assets/audio/<file>.wav). */
  files: string[];
  /** Every take at this loudness, so none stands out. */
  level?: number;
  /** One recipe per file. The first option is the one in the game. A loudness here replaces the slot's. */
  options: [name: string, recipes: Recipe[], level?: number][];
}

const c = (n: string, t = 0, r = 1, g = 1): Layer => ['casino/' + n, t, r, g];
const u = (n: string, t = 0, r = 1, g = 1): Layer => ['ui/' + n, t, r, g];
const n = (f: string, t = 0, r = 1, g = 1): Layer => ['real/' + f, t, r, g];
/** Button sounds: a wooden key, cut so the touch is heard at once, on a table (1 light, 3 low). */
const wood = (r: number, t = 0, g = 1, ring = 95): Layer => ['real/click_3', t, r, g, [7, ring]];
const under = (n: 1 | 3, r: number, t = 0, g = 0.5): Layer => ['casino/die-throw-' + n, t, r, g, [7, 70]];
/** Older button sounds: a soft drop, and a tap on the table. */
const drop = (r: number, t = 0, g = 1) => u('drop_002', t, r, g);
const table = (r: number, t = 0, g = 1): Layer => ['casino/die-throw-1', t, r, g, [1, 50]];
const files = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${name}${i + 1}`);
const run = (n: string, rates: number[], step: number, from = 0, g = 1) => rates.map((r, i) => u(n, from + i * step, r, g));
const notes = (rates: number[], step: number, from = 0) => rates.map((r, i) => n('alarm', from + i * step, r));
const one = (id: string, label: string, options: [string, Recipe, number?][]): SoundSlot => ({
  id, label, files: [id], options: options.map(([name, r, level]) => [name, [r], level]),
});

/** One clean hit cut out of a real card recording, with nothing added. */
const hit = (n: string, after = 170, t = 0, r = 1, g = 1): Layer => ['casino/card-' + n, t, r, g, [14, after]];

/** The whole movement of one card: the paper slides, then lands. Thump removed. */
const paper = (n: string, r = 1, after = 110, t = 0, before = 95, lowCut = 380): Layer =>
  ['casino/card-' + n, t, r, 1, [before, after], [lowCut, 7500]];

/** The recordings that sound like the same hand and table: whole and untouched, only equally loud. */
const RAW_CARDS = ['place-1', 'place-2', 'place-3', 'place-4', 'slide-4'];

/** Measured pitch of each string recording, in Hz. */
const STRINGS: [string, number][] = [['string-1', 624], ['string-2', 742], ['string-3', 833], ['string-4', 985]];
/** A plucked string, `step` semitones above D4, muted after `ring` seconds. Hijaz is 0 1 4 5 7 8 10 12. */
const pluck = (step: number, t = 0, g = 1, ring = 1.1): Layer => {
  const hz = 293.66 * 2 ** (step / 12);
  const [file, own] = STRINGS.find(([, f]) => f >= hz * 0.98) ?? STRINGS[3];
  const speed = hz / own;
  return ['real/' + file, t, speed, 18 * g, [150, ring * 1000 * speed]];
};
const tune = (steps: number[], gap: number, from = 0) => steps.map((x, i) =>
  i === steps.length - 1 ? pluck(x, from + i * gap) : pluck(x, from + i * gap, 0.8, gap + 0.1));
const dum = (t: number, g = 1, r = 1) => n('darbuka-low', t, r, 0.8 * g);
const tak = (t: number, g = 1) => n('darbuka-high', t, 1, 2.2 * g);

/** A qanun note: two strings on one pitch, the second a moment later, with the metallic top rounded off.
 *  string-1 is left out: its octave is louder than its own note. */
const qanun = (step: number, t = 0, g = 1, ring = 0.7): Recipe => {
  const hz = 293.66 * 2 ** (step / 12);
  const pair = hz < 760 ? [STRINGS[1], STRINGS[2]] : [STRINGS[3], STRINGS[2]];
  return pair.map(([file, own], i): Layer => {
    const speed = hz / own;
    return ['real/' + file, t + i * 0.008, speed, 18 * g * (i ? 0.7 : 1), [150, ring * 1000 * speed], [0, 3800]];
  });
};
/** Qanun notes, each a little stronger. Each stops soon after the next begins, so Hijaz half steps never clash. */
const phrase = (steps: number[], gap: number, from = 0, ring = gap, last = 0.7) => steps.flatMap((x, i) =>
  qanun(x, from + i * gap, 0.65 + (0.35 * (i + 1)) / steps.length, i === steps.length - 1 ? last : ring));
/** Win, lose and كبوت are one small band in D: the low drum is tuned to the strings (at 1.15 it was an E). */
const low = (t: number, g = 1) => dum(t, g, 1.02);
/** A note with its octave above it, so the tune is also heard on a phone, which has no low notes. */
const full = (step: number, t: number, g = 1, ring = 0.7): Recipe => [...qanun(step, t, g, ring), ...qanun(step + 12, t + 0.004, g * 0.35, ring * 0.7)];
/** A tune as [step, start, volume]. Each note stops as the next begins, the last one at `end`. */
const melody = (line: [step: number, t: number, g: number][], end: number) => line.flatMap(([step, t, g], i) =>
  full(step, t, g, Math.max(0.06, (line[i + 1]?.[1] ?? end) - t)));
/** One string struck again and again, dying away, as a qanun player holds a long note. */
const tremble = (step: number, from: number, count: number, g: number) => Array.from({ length: count }, (_, i) =>
  qanun(step, from + i * 0.08, g * (1 - i / count), 0.12)).flat();
/** A low drum with a dry skin: silent `ring` seconds after its hit, so it is over before the cards are dealt. */
const thud = (t: number, g = 1, ring = 0.2, r = 1.15): Layer => ['real/darbuka-low', t, r, 0.8 * g, [3, ring * 1000 * r]];
/** A knock that is heard at `t` itself, and a qanun note that is silent `ring` seconds after it. For beats that must fall together. */
const rap = (t: number, r: number, g = 1): Layer => ['real/click_3', t, r, g, [6, 160]];
const held = (step: number, t: number, g: number, ring: number): Recipe =>
  qanun(step, t, g).map(([file, at, speed, volume, , tone]) => [file, at, speed, volume, [18, ring * 1000 * speed], tone]);
/** A qanun note that is silent `ring` seconds after its hit, damped by the finger: `qanun` rings on under the next note. */
const damped = (step: number, t = 0, g = 1, ring = 0.7, before = 20): Recipe =>
  qanun(step, t, g, ring).map(([file, at, r, v, crop, tone]): Layer => [file, at, r, v, [before, crop![1]], tone]);
/** With its lower octave, as a qanun is played with both hands. A slowed string answers late, so it starts at its hit. */
const both = (step: number, t = 0, g = 1, ring = 0.7): Recipe => [...damped(step, t, g, ring), ...damped(step - 12, t + 0.012, 0.45 * g, ring, 8)];
/** The low drum tuned to the strings' own D, and damped after `ring` seconds. */
const deep = (t: number, g = 1, ring = 1): Layer => ['real/darbuka-low', t, 1.02, 0.8 * g, [5, ring * 1000]];
/** Two pairs of hands, never quite together. The low thump is taken out. */
const clap = (t: number, g = 1): Recipe => [[1.2, 0], [1.45, 0.013]].map(([r, late]): Layer =>
  ['real/darbuka-high', t + late, r, 6 * g, undefined, [500, 7000]]);
/** Wooden knock. */
const knock = (t: number, r: number, g = 1): Layer => n('click_3', t, r, g);

/** A small cup, with the glassy top rounded off. */
const soft = (x: string, t: number, r: number, g = 1): Layer => ['ui/' + x, t, r, g, undefined, [0, 4500]];

const UP = [1, 1.26, 1.5], UP4 = [1, 1.26, 1.5, 2], DOWN = [1, 0.84, 0.67];

export const SOUND_SLOTS: SoundSlot[] = [
  { id: 'cards', label: 'Card lands on the table (5 takes)', files: files('card', 5), level: 0.1, options: [
    ['Raw', RAW_CARDS.map((x) => [c('card-' + x)])],
    ...RAW_CARDS.map((x, i): [string, Recipe[]] => [`Only take ${i + 1}`, RAW_CARDS.map(() => [c('card-' + x)])]),
  ] },
  { id: 'card-select', label: 'Card lifted in the hand (3 takes)', files: files('card-select', 3), level: 0.1, options: [
    ['Raw slides', ['slide-1', 'slide-2', 'slide-3'].map((x) => [c('card-' + x)])],
    ['Brighter slides', ['slide-5', 'slide-6', 'slide-5'].map((x) => [c('card-' + x)])],
    ['Placed', ['place-1', 'slide-8', 'place-1'].map((x) => [c('card-' + x)])],
    ...['slide-1', 'slide-2', 'slide-3'].map((x, i): [string, Recipe[]] => [`Only take ${i + 1}`, [0, 1, 2].map(() => [c('card-' + x)])]),
  ] },
  { id: 'deal', label: 'Dealing (3 takes)', files: files('deal', 3), level: 0.1, options: [
    ['Raw', ['slide-2', 'slide-3', 'slide-6'].map((x) => [c('card-' + x)])],
    ['Same as playing', RAW_CARDS.slice(0, 3).map((x) => [c('card-' + x)])],
  ] },
  { id: 'collect', label: 'Taking the trick (2 takes)', files: files('collect', 2), level: 0.1, options: [
    ['Raw', ['shove-3', 'shove-4'].map((x) => [c('card-' + x)])],
    ['Same as dealing', ['slide-2', 'slide-6'].map((x) => [c('card-' + x)])],
  ] },
  one('floor-flip', 'Floor card turns over', [['Raw', [c('card-place-3')]], ['Paper', [paper('place-3')]], ['Slide', [paper('slide-3')]], ['Hit only', [hit('place-3')]]]),
  one('sawa', 'سوا, cards are laid open', [
    ['Raw', [c('card-fan-1')], 0.13],
    ['Before', [c('card-fan-1')], 0.2],
    ['Fan and place', [c('card-fan-1'), c('card-place-1', 0.45), c('card-place-3', 0.58)]], ['Big fan', [c('card-fan-2')]], ['Fan and chime', [c('card-fan-1'), u('confirmation_002', 0.4, 1, 0.6)]],
  ]),
  // One piece of wood at the pitches of the old drops. The loudness of each is set so the ear hears them equal.
  one('ui-tap', 'Button: normal tap', [
    ['Wooden key', [wood(1.3, 0, 1, 110), under(1, 1.3)], 0.088],
    ['Soft drop', [drop(1)], 0.1],
    ['Before', [table(1.3)], 0.12],
    ['Wood', [knock(0, 1.2)], 0.1],
    ['Short tick', [u('select_002')], 0.09],
    ['Quiet tap', [hit('place-2', 35)]],
    ['click', [n('click_2')]], ['soft click', [n('click_3')]],
    ['Soft', [u('select_001')]], ['Click', [u('click_002')]], ['Switch', [u('switch_002')]], ['Drop', [u('drop_002')]], ['Card tap', [c('card-place-2', 0, 1.5)]],
  ]),
  one('ui-main', 'Button: main action', [
    ['Large wooden key', [wood(1, 0, 1, 150), under(3, 1, 0, 1.6)], 0.099],
    ['Deep drop', [drop(0.75)], 0.087], ['Table', [table(1)], 0.12], ['Wood', [knock(0, 0.95)], 0.09], ['Same as a tap', [drop(1)], 0.1],
  ]),
  one('ui-switch', 'Button: switch or choice', [
    ['Small wooden key', [wood(1.7, 0, 1, 90), under(1, 1.7, 0, 0.4)], 0.081],
    ['High drop', [drop(1.3)], 0.107], ['Table', [table(1.6)], 0.12], ['Wood', [knock(0, 1.6)], 0.1], ['Same as a tap', [drop(1)], 0.1],
  ]),
  one('ui-open', 'Button: opens a window', [
    ['Two wooden keys up', [wood(1.12, 0, 0.8), under(1, 1.12, 0, 0.4), wood(1.5, 0.06), under(1, 1.5, 0.06)], 0.083],
    ['Two drops up', [drop(0.85, 0, 0.7), drop(1.15, 0.06)], 0.083], ['Table', [table(1.1, 0, 0.7), table(1.5, 0.06)], 0.1],
    ['Wood', [knock(0, 1.05, 0.7), knock(0.07, 1.4)], 0.08], ['Same as a tap', [drop(1)], 0.1],
  ]),
  one('ui-close', 'Button: closes or goes back', [
    ['Two wooden keys down', [wood(1.5, 0, 0.8), under(1, 1.5, 0, 0.4), wood(1.05, 0.06, 1, 115), under(3, 1.05, 0.06, 0.8)], 0.096],
    ['Two drops down', [drop(1.15, 0, 0.7), drop(0.8, 0.06)], 0.073], ['Table', [table(1.5, 0, 0.7), table(1.1, 0.06)], 0.1],
    ['Wood', [knock(0, 1.4, 0.7), knock(0.07, 1)], 0.075], ['Same as a tap', [drop(1)], 0.1],
  ]),
  one('chat-ping', 'New message', [
    ['Two soft strings', [...qanun(7, 0, 0.6, 0.2), ...qanun(12, 0.09, 1, 0.35)], 0.1],
    ['Before', [pluck(14, 0, 1, 0.4)], 0.2],
    ['Soft note', notes([1.5], 0)],
    ['Quiet slide', [hit('slide-2', 90)]],
    ['soft click', [n('click_3', 0, 1.2)]], ['small bell', [n('Ding')]],
    ['Drop', [u('drop_003')]], ['Pop', [u('select_006')]], ['Pluck', [u('pluck_002')]], ['Glass', [u('glass_004')]],
  ]),
  // A buy and its doubles are one story: the seal or plate is taken up on the first beat and lands on the last (0.25 s, قهوة 0.38 s).
  // دبل is two beats, ثري three, فور four and قهوة five, and each lands one string higher.
  one('bid-sun', 'صن', [
    ['Light wood, open strings', [rap(0, 1.25, 0.6), rap(0.25, 1.05, 1), thud(0.25, 0.4, 0.12, 1.3), ...held(0, 0.12, 0.45, 0.12), ...held(7, 0.25, 0.9, 0.24), ...held(12, 0.258, 0.6, 0.24)], 0.1416],
  ]),
  one('bid-hokm', 'حكم', [
    ['Dark wood, one low string', [rap(0, 0.9, 0.7), rap(0.25, 0.62, 1.7), thud(0.25, 0.7), tak(0.25, 0.5), ...held(0, 0.25, 0.75, 0.22)], 0.1416],
  ]),
  one('bid-double', 'دبل', [
    ['Two beats', [thud(0, 0.75, 0.14), tak(0, 0.5), thud(0.25, 1), tak(0.25, 0.8), rap(0.25, 0.7, 1.2), ...held(4, 0.25, 0.65, 0.36)], 0.15],
  ]),
  one('bid-triple', 'ثري', [
    ['Three beats', [thud(0, 0.7, 0.12), tak(0, 0.4), tak(0.125, 1.4), thud(0.25, 1.1, 0.2, 1.1), tak(0.25, 1), rap(0.25, 0.65, 1.3), ...held(5, 0.25, 0.7, 0.36)], 0.159],
  ]),
  one('bid-four', 'فور', [
    ['Four beats', [thud(0, 0.7, 0.08), tak(0, 0.4), tak(0.083, 1.2), tak(0.167, 1.6), thud(0.25, 1.2, 0.2, 1.05), tak(0.25, 1.6), rap(0.25, 0.65, 2), ...held(0, 0.25, 0.4, 0.36), ...held(7, 0.258, 0.8, 0.36)], 0.168],
  ]),
  one('bid-qahwa', 'قهوة', [
    ['Five beats, chord and a cup', [thud(0, 0.75, 0.1), tak(0, 0.35), tak(0.095, 1.3), thud(0.19, 0.85, 0.1), tak(0.19, 0.35), tak(0.285, 1.8), thud(0.38, 1.4, 0.2, 1), tak(0.38, 1.3), rap(0.38, 0.55, 1.6), ...held(0, 0.38, 0.6, 0.4), ...held(7, 0.383, 0.7, 0.4), ...held(12, 0.386, 0.9, 0.45), soft('glass_001', 0.38, 1.1, 0.5)], 0.1247],
    ['Three hits', [dum(0, 0.8, 1.15), tak(0.15, 1.3), dum(0.3, 1, 1.15), ...qanun(0, 0.3, 0.5, 0.4)], 0.13],
    ['Before', [dum(0), tak(0.17), tak(0.26, 0.8), dum(0.36, 1.1)], 0.2],
    ['Slam and drum', [hit('place-1', 260, 0, 0.7), n('dum', 0.02, 0.8, 5)]],
    ['Heavy card', [hit('place-1', 260, 0, 0.7)]],
    ['low drum', [n('dum')]],
    ['Chips and slap', [c('chips-collide-1'), c('card-place-1', 0.28, 0.7), u('drop_001', 0.28, 0.5, 0.6)]], ['Coffee cups', [u('glass_001'), u('glass_003', 0.14, 1.1), u('glass_001', 0.3, 1.25)]], ['Low thud', [u('bong_001', 0, 0.7)]],
  ]),
  one('card-pick', 'Choosing a card in قيد', [
    ['Short slide', [c('card-slide-1')], 0.12],
    ['Before', [c('card-slide-2')], 0.2],
    ['Paper', [paper('slide-2', 1.15, 50, 0, 50)]],
    ['Clean', [hit('place-2', 60)]],
    ['click', [n('click_2')]],
    ['Tap', [c('card-place-2', 0, 1.3)]], ['Slide', [c('card-slide-3', 0, 1.3)]], ['Click', [u('select_002')]],
  ]),
  one('qayd-open', 'قيد opens', [
    ['Two knocks and a question', [rap(0, 0.85, 1.2), tak(0, 0.4), rap(0.14, 0.7, 1.6), tak(0.14, 0.6), thud(0.14, 0.5), ...held(4, 0.14, 0.4, 0.15), ...held(5, 0.3, 0.65, 0.6)], 0.136],
    ['Two knocks', [knock(0, 0.8, 0.8), knock(0.14, 0.7), ...qanun(0, 0.14, 0.4, 0.3)], 0.13],
    ['Before', [c('card-fan-1')], 0.2],
    ['knock', [n('click_4')]], ['low note', notes([0.75], 0)],
    ['Pull out cards', [c('cards-pack-take-out-1')]], ['Fan', [c('card-fan-2')]], ['Question', [u('question_001')]],
  ]),
  one('qayd-win', 'قيد was right', [
    ['The question is answered', [...held(5, 0, 0.6, 0.11), ...held(7, 0.1, 0.8, 0.11), ...held(12, 0.2, 1.1, 0.85), ...held(7, 0.206, 0.5, 0.7), ...held(0, 0.2, 0.35, 0.5), rap(0, 0.85, 0.7), rap(0.1, 0.85, 0.9), rap(0.2, 0.6, 1.6), thud(0.2, 0.6), tak(0.2, 1.4)], 0.157],
    ['Strings up', [...phrase([4, 7, 12], 0.1, 0, 0.4), dum(0, 0.5, 1.15), tak(0.2)], 0.16],
    ['Before', [...tune([4, 5, 7], 0.11), dum(0, 0.7), tak(0.22)], 0.2],
    ['Two notes up', notes([1, 1.5], 0.13)],
    ['Two firm cards', [hit('place-1', 120, 0, 0.9), hit('place-3', 200, 0.17, 0.8)]],
    ['deep bell', [n('ding_deep')]],
    ['Confirm', [u('confirmation_001')]], ['Slap and confirm', [c('card-place-1', 0, 0.8), u('confirmation_002', 0.16)]], ['Plucks up', run('pluck_001', UP, 0.11)],
  ]),
  one('qayd-fail', 'قيد was wrong', [
    ['It gives way', [...held(4, 0, 0.75, 0.1), ...held(1, 0.1, 0.8, 0.1), ...held(0, 0.2, 0.85, 0.7), rap(0.2, 0.5, 1.6), thud(0.2, 0.35, 0.22, 0.9)], 0.14],
    ['Half step down', [...qanun(1, 0, 0.8, 0.1), ...qanun(0, 0.19, 0.8, 0.5), dum(0.19, 0.35, 1.15)], 0.14],
    ['Before', tune([4, 1, 0], 0.17), 0.2],
    ['Two notes down', notes([0.84, 0.63], 0.17)],
    ['Pushed away', [hit('shove-4', 300, 0, 0.8)]],
    ['low buzz', [n('negative_sound2')]], ['falling', [n('negative_sound')]],
    ['Error', [u('error_004')]], ['Low error', [u('error_006', 0, 0.85)]], ['Plucks down', run('pluck_001', DOWN, 0.15)],
  ]),
  one('round-win', 'You win the round', [
    ['Strings up in D', [low(0, 0.45), tak(0.18, 0.6), low(0.38, 0.5), ...melody([[0, 0, 0.85], [4, 0.1, 0.9], [5, 0.19, 0.9], [7, 0.28, 0.95]], 0.38), ...qanun(0, 0.38, 0.5, 0.65), ...qanun(7, 0.39, 0.6, 0.65), ...full(12, 0.4, 1, 0.7)], 0.16],
    ['Hijaz up', [...phrase([0, 4, 5, 7], 0.09, 0, 0.09, 0.5), ...qanun(12, 0.38), dum(0, 0.6, 1.15), tak(0.18, 0.8), dum(0.38, 0.7, 1.15)], 0.16],
    ['Before', [...tune([0, 1, 4, 5, 7], 0.1), pluck(12, 0.54), dum(0, 0.8), tak(0.4, 0.8), dum(0.54)], 0.2],
    ['Notes up', notes(UP, 0.13)],
    ['Cards gathered', [c('card-fan-1'), hit('place-1', 220, 0.62, 0.8)]],
    ['chimes', [n('chimes')]],
    ['Plucks up', run('pluck_001', UP, 0.12)], ['Chips', [c('chips-handle-1'), c('chips-stack-1', 0.4)]], ['Glass up', run('glass_002', UP, 0.12)], ['Confirm', [u('confirmation_003')]],
  ]),
  one('round-lose', 'You lose the round', [
    ['Strings down in D', [...melody([[5, 0, 0.9], [4, 0.14, 0.8], [1, 0.28, 0.75]], 0.42), ...full(0, 0.43, 0.8, 0.65), low(0.43, 0.3)], 0.14],
    ['Hijaz down', [...qanun(5, 0, 0.9, 0.05), ...qanun(4, 0.14, 0.8, 0.1), ...qanun(1, 0.28, 0.75, 0.05), ...qanun(0, 0.43, 0.75, 0.6), dum(0.43, 0.35, 1.15)], 0.14],
    ['Before', tune([7, 5, 4, 1, 0], 0.16), 0.2],
    ['Notes down', notes(DOWN, 0.18)],
    ['Pushed away', [hit('shove-2', 300, 0, 0.75)]],
    ['low buzz', [n('negative_sound2')]],
    ['Plucks down', run('pluck_001', DOWN, 0.16)], ['Soft low', run('pluck_002', [0.8, 0.6], 0.2)], ['Cards dropped', [c('card-shove-1', 0, 0.8), c('card-place-4', 0.3, 0.7)]],
  ]),
  one('kaboot', 'كبوت for you', [
    ['Strike, run and chord', [
      low(0, 0.8), tak(0, 0.8), ...full(0, 0, 0.8, 0.14), ...full(7, 0.01, 0.8, 0.14), tak(0.32, 0.6), tak(0.44, 0.8),
      ...melody([0, 1, 4, 5, 7, 8, 10].map((x, i) => [x, 0.14 + i * 0.06, 0.55 + i * 0.05]), 0.56),
      low(0.56, 0.8), tak(0.56, 0.7), ...qanun(0, 0.56, 0.7, 1.6), ...qanun(7, 0.57, 0.7, 1.6), ...full(12, 0.58, 1, 1.7), ...qanun(16, 0.59, 0.6, 1.4),
      ...tremble(12, 0.8, 9, 0.2),
    ], 0.17],
    ['Drums and strings', [dum(0, 0.8, 1.15), tak(0.14), tak(0.21), dum(0.32, 0.7, 1.15), ...phrase([0, 1, 4, 5, 7, 8, 10], 0.075, 0.34, 0.075, 0.075), ...qanun(0, 0.88, 0.7, 1), ...qanun(7, 0.9, 0.7, 1), ...qanun(12, 0.92, 1, 1), dum(0.88, 0.9, 1.15), tak(1.04, 0.7)], 0.17],
    ['Before', [dum(0), tak(0.14), tak(0.21), dum(0.32), ...tune([0, 1, 4, 5, 7, 8, 10], 0.08, 0.34), pluck(0, 0.94), pluck(7, 0.96), pluck(12, 0.98), dum(0.94, 1.1)], 0.2],
    ['Notes and chimes', [...notes(UP4, 0.1), n('chimes', 0.4)]],
    ['Four slams', [hit('place-1', 110), hit('place-3', 110, 0.15), hit('place-2', 110, 0.3), hit('place-1', 300, 0.48, 0.7)]],
    ['slam and notes', [hit('place-1', 300, 0, 0.7, 0.5), ...notes(UP4, 0.1, 0.22)]],
    ['Slap and plucks', [c('card-place-1', 0, 0.7), u('drop_001', 0, 0.5, 0.7), ...run('pluck_001', UP4, 0.09, 0.25)]], ['Chips rain', [c('chips-collide-1'), c('chips-collide-3', 0.2), c('chips-handle-6', 0.4), u('confirmation_001', 0.5)]], ['Glass up', run('glass_002', [1, 1.26, 1.5, 2, 2.5], 0.09)],
  ]),
  one('kaboot-lose', 'كبوت against you', [
    ['Sinks with the word', [
      low(0, 0.4), ...melody([[8, 0, 0.9], [7, 0.13, 0.8], [4, 0.26, 0.8], [1, 0.42, 0.75]], 0.57),
      low(0.58, 0.45), ...full(0, 0.58, 0.85, 1.2), ...qanun(-5, 0.6, 0.5, 1.1),
    ], 0.15],
    ['Slow drop', [...qanun(8, 0, 0.9, 0.08), ...qanun(7, 0.18, 0.8, 0.2), ...qanun(1, 0.36, 0.8, 0.12), ...qanun(0, 0.58, 0.8, 0.8), dum(0, 0.4), dum(0.58, 0.5)], 0.15],
    ['Before', [dum(0, 1, 0.8), pluck(1, 0.05, 1, 0.38), pluck(0, 0.35), pluck(-12, 0.35), dum(0.35, 1, 0.7)], 0.2],
    ['Low notes', notes([0.67, 0.56, 0.5], 0.2)],
    ['Heavy card', [hit('place-1', 300, 0, 0.62)]],
    ['deep buzz', [n('negative_sound2', 0, 0.7)]], ['slam and drum', [hit('place-1', 300, 0, 0.62), n('dum', 0.02, 0.7, 5)]],
    ['Slap and thud', [c('card-place-2', 0, 0.6), u('bong_001', 0.05, 0.5)]], ['Low error', [u('error_006', 0, 0.6)]], ['Plucks down', run('pluck_002', [0.8, 0.67, 0.5], 0.17)],
  ]),
  one('match-win', 'You win the match', [
    ['Celebration in D', [
      low(0, 0.6), tak(0.16, 0.7), tak(0.48, 0.7), low(0.64, 0.6), tak(0.64, 1), tak(0.96, 1), tak(1.12, 1), tak(1.2, 1),
      ...melody([[7, 0, 0.8], [8, 0.16, 0.65], [7, 0.24, 0.7], [5, 0.32, 0.7], [4, 0.48, 0.75], [5, 0.64, 1], [7, 0.8, 0.8], [8, 0.96, 0.95], [7, 1.04, 0.75], [8, 1.12, 0.85], [10, 1.2, 0.95]], 1.28),
      ...qanun(0, 0, 0.5, 0.4), ...qanun(0, 0.64, 0.5, 0.28), ...qanun(-2, 0.96, 0.5, 0.28),
      low(1.28, 0.9), tak(1.28, 0.7), ...qanun(0, 1.28, 0.7, 1.4), ...qanun(7, 1.29, 0.7, 1.4), ...full(12, 1.3, 1, 1.5), ...qanun(16, 1.31, 0.7, 1.3),
      ...tremble(12, 1.6, 9, 0.2),
    ], 0.17],
    ['Celebration', [dum(0, 0.8, 1.15), tak(0.16), tak(0.48), dum(0.64, 0.8, 1.15), tak(0.96), tak(1.12), tak(1.2), dum(1.28, 0.9, 1.15), tak(1.44, 0.8), ...phrase([7, 8, 7, 5, 4, 5, 7, 10], 0.16, 0, 0.06, 0.06), ...qanun(0, 1.28, 0.7, 1.2), ...qanun(7, 1.3, 0.7, 1.2), ...qanun(12, 1.32, 1, 1.2), ...qanun(16, 1.34, 0.6, 1.2)], 0.17],
    ['Before', [dum(0), tak(0.16), tak(0.48), dum(0.64), tak(0.96), dum(1.28), tak(1.44), tak(1.6), tak(1.68), dum(1.76, 1.1), ...tune([7, 8, 7, 5, 4, 5, 7, 8, 10], 0.18), pluck(0, 1.76), pluck(7, 1.78), pluck(12, 1.8)], 0.2],
    ['Notes and chimes', [...notes([1, 1.26, 1.5, 1.5, 2], 0.15), n('chimes', 0.6)]],
    ['Spread and slam', [c('card-fan-1'), c('card-fan-1', 0.35, 1.1), hit('place-1', 300, 1, 0.7)]],
    ['long note', [n('alarm2')]],
    ['Plucks and chips', [...run('pluck_001', UP4, 0.13), c('chips-handle-3', 0.5, 1, 0.7), u('confirmation_001', 0.62, 1, 0.7)]], ['Glass and chips', [...run('glass_002', UP4, 0.13), c('chips-collide-2', 0.55)]], ['Confirm twice', [u('confirmation_001'), u('confirmation_001', 0.3, 1.26)]],
  ]),
  one('match-lose', 'You lose the match', [
    ['The last cup', [
      low(0, 0.3), ...qanun(0, 0, 0.45, 0.6), ...melody([[7, 0, 0.9], [8, 0.18, 0.6], [7, 0.26, 0.75], [5, 0.38, 0.8], [4, 0.52, 0.8], [1, 0.72, 0.75]], 0.93),
      low(0.94, 0.4), ...full(0, 0.94, 0.85, 1.4), ...qanun(-5, 0.96, 0.5, 1.3), ...qanun(7, 0.98, 0.3, 1.2),
    ], 0.15],
    ['Slow Hijaz down', [...qanun(7, 0, 0.9, 0.2), ...qanun(5, 0.22, 0.85, 0.12), ...qanun(4, 0.44, 0.8, 0.2), ...qanun(1, 0.68, 0.75, 0.15), ...qanun(0, 0.94, 0.75, 1.1), ...qanun(7, 0.96, 0.35, 1.1), dum(0, 0.35), dum(0.94, 0.45)], 0.15],
    ['Before', [...tune([7, 5, 4, 1, 0], 0.26), dum(0, 0.6, 0.8), dum(1.04, 0.7, 0.75)], 0.2],
    ['Slow notes down', notes([1, 0.84, 0.67, 0.5], 0.24)],
    ['Cards put away', [hit('shove-2', 300, 0, 0.75), hit('shove-4', 300, 0.4, 0.68)]],
    ['Slow plucks down', run('pluck_001', [0.84, 0.67, 0.56, 0.42], 0.22)], ['Low thud', [u('bong_001', 0, 0.55)]], ['Cards away', [c('card-shuffle', 0, 0.85)]],
  ]),
  one('rank-up', 'Rank goes up', [
    ['Up to the hit', [...damped(7, 0, 0.6, 0.3), ...damped(12, 0.09, 0.7, 0.3), ...damped(16, 0.18, 0.8, 0.12), deep(0.27, 0.7), tak(0.27, 0.6), ...both(19, 0.27, 1, 1), ...damped(12, 0.275, 0.55, 1), ...damped(0, 0.28, 0.35, 1)], 0.118],
    ['Before', phrase([7, 12, 16, 19], 0.09, 0, 0.4), 0.12],
    ['Before', run('glass_002', UP4, 0.1), 0.1891],
    ['Notes up', notes(UP, 0.13)],
  ]),
  one('rank-down', 'Rank goes down', [
    ['Down to rest', [...damped(7, 0, 0.8, 0.2), ...damped(4, 0.15, 0.75, 0.22), deep(0.32, 0.45), ...damped(0, 0.32, 0.9, 1), ...damped(7, 0.33, 0.25, 0.8)], 0.105],
    ['Before', [...qanun(7, 0, 0.9, 0.3), ...qanun(4, 0.15, 0.8, 0.3), ...qanun(0, 0.32, 0.75, 0.6)], 0.11],
    ['Before', [u('minimize_006')], 0.3885],
    ['Notes down', notes(DOWN, 0.18)],
  ]),
  one('my-turn', 'Your turn', [
    ['Two low strings', [...qanun(0, 0, 0.6, 0.12), ...qanun(5, 0.11, 0.9, 0.3)], 0.08],
    ['One string', qanun(5, 0, 1, 0.35), 0.08],
    ['Two knocks', [knock(0, 0.9, 0.7), knock(0.1, 1.15)], 0.08],
  ]),
  one('time-low', 'Time is running out (one of three knocks)', [
    ['Wood', [knock(0, 0.85)], 0.1], ['Higher wood', [knock(0, 1.2)], 0.1], ['Drum edge', [tak(0)], 0.1],
  ]),
  one('match-found', 'Match found', [
    ['Drum and strings', [dum(0, 0.7, 1.15), tak(0.14, 0.7), ...phrase([0, 4, 7, 12], 0.09, 0.26, 0.09, 0.5), dum(0.53, 0.7, 1.15)], 0.16],
    ['Strings only', phrase([0, 4, 7, 12], 0.1, 0, 0.1, 0.5), 0.14],
    ['Drum call', [dum(0, 0.8, 1.15), tak(0.14), tak(0.21), dum(0.32, 0.9, 1.15)], 0.16],
  ]),
  one('seat-taken', 'Quick play: one more player', [
    ['Knock and string', [knock(0, 1.1), ...qanun(7, 0.012, 0.6, 0.15)], 0.1], ['Knock', [knock(0, 1.1)], 0.1], ['String', qanun(7, 0, 1, 0.2), 0.1],
  ]),
  one('player-join', 'Somebody sits down', [
    ['Knock, then up', [knock(0, 1, 0.8), ...qanun(4, 0.07, 0.7, 0.1), ...qanun(7, 0.17, 0.9, 0.3)], 0.1],
    ['Two strings up', [...qanun(0, 0, 0.7, 0.1), ...qanun(7, 0.1, 1, 0.3)], 0.1],
  ]),
  one('player-leave', 'Somebody leaves', [
    ['Down, then a knock', [...qanun(7, 0, 0.8, 0.1), ...qanun(4, 0.1, 0.7, 0.16), knock(0.24, 0.8, 0.6)], 0.09],
    ['Two strings down', [...qanun(7, 0, 0.9, 0.1), ...qanun(0, 0.1, 0.7, 0.3)], 0.09],
  ]),
  one('message-pop', 'My message appears', [
    ['Knock and high string', [knock(0, 1.5, 0.7), ...qanun(12, 0.01, 0.7, 0.1)], 0.1], ['Soft drop', [drop(1.15)], 0.1], ['Knock', [knock(0, 1.5)], 0.1],
  ]),
  one('count-tick', 'Points counting up (one tick)', [
    ['Light wood', [knock(0, 1.7)], 0.09], ['Short string', qanun(7, 0, 1, 0.05), 0.09],
  ]),
  one('count-end', 'Points stop counting', [
    ['Deep wood', [knock(0, 1.05), table(0.8, 0.004, 0.5)], 0.105], ['Light wood', [knock(0, 1.7)], 0.09],
  ]),
  one('rank-reveal', 'The rank appears', [
    ['Roll into a wide chord', [deep(0, 0.5), tak(0.12, 0.45), tak(0.24, 0.5), tak(0.34, 0.55), tak(0.42, 0.6), tak(0.49, 0.7), tak(0.55, 0.8), tak(0.6, 0.9), ...damped(0, 0.28, 0.65, 0.12), ...damped(4, 0.37, 0.75, 0.1), ...damped(5, 0.46, 0.8, 0.1), ...damped(7, 0.55, 0.9, 0.2), deep(0.66, 0.9), ...damped(0, 0.66, 0.6, 1.3), ...damped(7, 0.675, 0.65, 1.3), ...both(12, 0.69, 1, 1.3), ...damped(16, 0.71, 0.4, 1.1)], 0.172],
    ['Before', [dum(0, 0.6, 1.15), tak(0.12, 0.6), tak(0.2, 0.7), ...phrase([0, 4, 5, 7], 0.09, 0.28, 0.09, 0.09), ...qanun(0, 0.66, 0.6, 0.8), ...qanun(7, 0.68, 0.7, 0.8), ...qanun(12, 0.7, 1, 0.8), dum(0.66, 0.8, 1.15)], 0.17],
    ['Slow strings', phrase([0, 7, 12, 16], 0.16, 0, 0.3, 0.8), 0.14],
  ]),
  one('project', 'Projects are laid open', [
    ['Rolled chord', [...qanun(0, 0, 0.7, 0.35), ...qanun(4, 0.045, 0.8, 0.35), ...qanun(7, 0.09, 1, 0.35)], 0.12],
    ['Two strings and a tap', [...qanun(4, 0, 0.8, 0.1), ...qanun(7, 0.1, 1, 0.3), tak(0.1, 0.5)], 0.12],
  ]),
  one('baloot', 'بلوت', [
    ['Tap and high chord', [dum(0, 0.6, 1.15), tak(0.12, 0.6), ...qanun(7, 0.22, 0.7, 0.4), ...qanun(12, 0.25, 0.9, 0.4), ...qanun(16, 0.28, 0.8, 0.4)], 0.14],
    ['Strings up', phrase([4, 7, 12], 0.08, 0, 0.2, 0.4), 0.13],
  ]),
  one('emote-cheer', 'Emote: clapping', [
    ['Hands clapping', [deep(0, 0.25, 0.35), ...clap(0, 0.85), ...clap(0.15, 0.7), ...clap(0.3, 0.9), ...clap(0.375, 0.7), ...clap(0.45, 1.1), deep(0.45, 0.35, 0.35)], 0.122],
    ['Before', [tak(0), tak(0.15, 0.8), tak(0.3), tak(0.375, 0.7), tak(0.45, 1.1)], 0.13],
    ['Claps and a string', [tak(0), tak(0.14, 0.8), tak(0.28), ...qanun(12, 0.28, 0.8, 0.3)], 0.13],
  ]),
  one('emote-fire', 'Emote: fire', [
    ['Fast run and a hit', [...damped(7, 0, 0.75, 0.06), ...damped(8, 0.055, 0.8, 0.065), ...damped(10, 0.11, 0.9, 0.065), deep(0.165, 0.6), tak(0.165, 0.8), ...both(12, 0.165, 1, 0.55)], 0.112],
    ['Before', [...phrase([7, 8, 10, 12], 0.055, 0, 0.055, 0.25), dum(0.165, 0.7, 1.15)], 0.13],
    ['Drum roll', [tak(0, 0.5), tak(0.06, 0.6), tak(0.12, 0.8), tak(0.18), dum(0.25, 1, 1.15)], 0.13],
  ]),
  one('emote-laugh', 'Emote: laughing', [
    ['Skipping strings and wood', [[12, 0, 0.8], [10, 0.095, 0.7], [12, 0.19, 1], [10, 0.285, 0.75]].flatMap(([x, at, g]) => [knock(at, 1.6, 0.05 * g), ...damped(x, at, g, 0.1)]).concat(both(7, 0.39, 0.85, 0.4)), 0.112],
    ['Before', [...qanun(12, 0, 0.9, 0.05), ...qanun(10, 0.1, 0.9, 0.05), ...qanun(12, 0.2, 1, 0.05), ...qanun(10, 0.3, 0.9, 0.05), ...qanun(7, 0.4, 0.9, 0.15)], 0.12],
    ['Skipping wood', [knock(0, 1.5), knock(0.1, 1.3), knock(0.2, 1.5), knock(0.3, 1.3), knock(0.4, 1.1)], 0.11],
  ]),
  one('emote-wow', 'Emote: wow', [
    ['Up and over, wide', [...damped(0, 0, 0.6, 0.16), ...damped(7, 0.1, 0.7, 0.2), ...both(12, 0.22, 1, 0.2), ...both(10, 0.4, 0.6, 0.45)], 0.112],
    ['Before', [...qanun(0, 0, 0.7, 0.1), ...qanun(7, 0.1, 0.8, 0.12), ...qanun(12, 0.22, 1, 0.16), ...qanun(10, 0.4, 0.7, 0.3)], 0.12],
    ['Wide jump', [...qanun(0, 0, 0.8, 0.14), ...qanun(12, 0.15, 1, 0.4)], 0.12],
  ]),
  one('emote-sad', 'Emote: sad', [
    ['Slow steps, then rest', [...damped(5, 0, 0.9, 0.17), ...damped(4, 0.16, 0.75, 0.22), ...damped(0, 0.34, 0.8, 0.5)], 0.112],
    ['Before', [...qanun(5, 0, 0.9, 0.14), ...qanun(4, 0.18, 0.8, 0.16), ...qanun(0, 0.38, 0.75, 0.4)], 0.11],
    ['One half step', [...qanun(1, 0, 0.9, 0.16), ...qanun(0, 0.2, 0.8, 0.4)], 0.11],
  ]),
  one('emote-grumble', 'Emote: cross', [
    ['Low strings on wood', [deep(0, 0.4, 0.55), knock(0, 0.65, 0.2), ...damped(1, 0, 0.9, 0.12), ...damped(0, 0.11, 0.8, 0.12), knock(0.22, 0.65, 0.15), ...damped(1, 0.22, 0.9, 0.12), deep(0.33, 0.5, 0.55), knock(0.33, 0.6, 0.25), ...damped(0, 0.33, 1, 0.45)], 0.112],
    ['Before', [dum(0, 0.6, 0.9), ...qanun(1, 0, 0.9, 0.07), ...qanun(0, 0.12, 0.9, 0.07), ...qanun(1, 0.24, 0.9, 0.07), ...qanun(0, 0.36, 0.9, 0.2), dum(0.36, 0.7, 0.9)], 0.12],
    ['Two heavy taps', [dum(0, 0.8, 0.9), dum(0.17, 1, 0.8)], 0.13],
  ]),
  one('emote-think', 'Emote: thinking', [
    ['Fingers, then a question', [knock(0, 0.85, 0.6), knock(0.12, 0.95, 0.7), knock(0.24, 1.1, 0.9), ...damped(4, 0.4, 0.45, 0.07), ...damped(5, 0.46, 0.7, 0.42)], 0.112],
    ['Before', [knock(0, 0.85, 0.7), knock(0.13, 0.95, 0.8), knock(0.26, 1.1), ...qanun(5, 0.45, 0.6, 0.25)], 0.1],
    ['Wood only', [knock(0, 0.85, 0.7), knock(0.13, 0.95, 0.8), knock(0.26, 1.1)], 0.1],
  ]),
  one('emote-hurry', 'Emote: hurry up', [
    ['Two quick pairs', [knock(0, 1.1, 0.8), knock(0.09, 1.15, 0.65), knock(0.24, 1.3), knock(0.33, 1.38, 0.85)], 0.122],
    ['Before', [knock(0, 1.1), knock(0.09, 1.1, 0.8), knock(0.24, 1.3), knock(0.33, 1.3, 0.8)], 0.1],
    ['Quick drum', [tak(0), tak(0.09, 0.8), tak(0.24), tak(0.33, 0.8)], 0.12],
  ]),
  one('emote-coffee', 'Emote: coffee', [
    ['Cups touch, one is put down', [soft('glass_001', 0, 1), soft('glass_001', 0.17, 1.25, 0.8), knock(0.34, 0.9, 0.12)], 0.105],
    ['Before', [soft('glass_001', 0, 1), soft('glass_001', 0.17, 1.25, 0.8)], 0.1],
    ['Cup and string', [soft('glass_001', 0, 1), ...qanun(7, 0.16, 0.8, 0.3)], 0.1],
  ]),
  one('emote-love', 'Emote: heart', [
    ['Three strings, warm below', [...both(7, 0, 0.7, 0.55), ...damped(12, 0.13, 0.75, 0.55), ...both(16, 0.26, 0.8, 0.6)], 0.112],
    ['Before', [...qanun(7, 0, 0.7, 0.3), ...qanun(12, 0.13, 0.8, 0.3), ...qanun(16, 0.26, 0.8, 0.35)], 0.1],
    ['Heartbeat', [dum(0, 0.7, 1.15), dum(0.16, 0.9, 1.15), ...qanun(12, 0.3, 0.5, 0.3)], 0.12],
  ]),
  one('emote-win', 'Emote: congratulations', [
    ['Drum and rising strings', [deep(0, 0.5), tak(0.08, 0.5), ...damped(4, 0.1, 0.65, 0.12), ...damped(7, 0.18, 0.8, 0.3), deep(0.26, 0.6), tak(0.26, 0.7), ...both(12, 0.26, 1, 0.6)], 0.112],
    ['Before', [dum(0, 0.6, 1.15), tak(0.1, 0.6), ...phrase([4, 7, 12], 0.08, 0.1, 0.2, 0.4), tak(0.34, 0.5)], 0.14],
    ['Strings up', phrase([7, 12, 16], 0.08, 0, 0.2, 0.4), 0.12],
  ]),
  one('emote-friendly', 'Emote: hello, fair play', [
    ['Knock and an open fifth', [knock(0, 0.95, 0.35), ...damped(0, 0.02, 0.8, 0.25), ...both(7, 0.14, 0.9, 0.55)], 0.112],
    ['Before', [knock(0, 0.95, 0.6), ...qanun(0, 0.02, 0.8, 0.13), ...qanun(4, 0.14, 0.9, 0.3)], 0.11],
    ['One warm string', qanun(4, 0, 1, 0.35), 0.11],
  ]),
];
