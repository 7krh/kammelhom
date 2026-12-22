/**
 * Choices offered in the sound lab, built from the CC0 recordings in tools/audio/packs.
 * A sound is a list of [file, start second, speed, volume]; speed also moves the pitch.
 * With `crop`, only that many ms before and after the recording's hit are used.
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
  /** One recipe per file. The first option is the suggested one. */
  options: [name: string, recipes: Recipe[]][];
}

const c = (n: string, t = 0, r = 1, g = 1): Layer => ['casino/' + n, t, r, g];
const u = (n: string, t = 0, r = 1, g = 1): Layer => ['ui/' + n, t, r, g];
const n = (f: string, t = 0, r = 1, g = 1): Layer => ['real/' + f, t, r, g];
/** Soft wooden knock for buttons. */
const wood = (r: number, after = 70): Layer => ['real/click_3', 0, r, 1, [6, after], [200, 5000]];
const files = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${name}${i + 1}`);
const run = (n: string, rates: number[], step: number, from = 0, g = 1) => rates.map((r, i) => u(n, from + i * step, r, g));
const notes = (rates: number[], step: number, from = 0) => rates.map((r, i) => n('alarm', from + i * step, r));
const one = (id: string, label: string, options: [string, Recipe][]): SoundSlot => ({
  id, label, files: [id], options: options.map(([name, r]) => [name, [r]]),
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

const UP = [1, 1.26, 1.5], UP4 = [1, 1.26, 1.5, 2], DOWN = [1, 0.84, 0.67];

export const SOUND_SLOTS: SoundSlot[] = [
  { id: 'cards', label: 'Card lands on the table (5 takes)', files: files('card', 5), level: 0.1, options: [
    ['Raw', RAW_CARDS.map((x) => [c('card-' + x)])],
    ...RAW_CARDS.map((x, i): [string, Recipe[]] => [`Only take ${i + 1}`, RAW_CARDS.map(() => [c('card-' + x)])]),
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
    ['Raw', [c('card-fan-1')]],
    ['Fan and place', [c('card-fan-1'), c('card-place-1', 0.45), c('card-place-3', 0.58)]], ['Big fan', [c('card-fan-2')]], ['Fan and chime', [c('card-fan-1'), u('confirmation_002', 0.4, 1, 0.6)]],
  ]),
  one('ui-click', 'Button click', [
    ['Soft wood', [wood(1.2)]],
    ['Quiet tap', [hit('place-2', 35)]],
    ['click', [n('click_2')]], ['soft click', [n('click_3')]],
    ['Soft', [u('select_001')]], ['Click', [u('click_002')]], ['Switch', [u('switch_002')]], ['Drop', [u('drop_002')]], ['Card tap', [c('card-place-2', 0, 1.5)]],
  ]),
  one('chat-ping', 'New message', [
    ['String', [pluck(14, 0, 1, 0.4)]],
    ['Soft note', notes([1.5], 0)],
    ['Quiet slide', [hit('slide-2', 90)]],
    ['soft click', [n('click_3', 0, 1.2)]], ['small bell', [n('Ding')]],
    ['Drop', [u('drop_003')]], ['Pop', [u('select_006')]], ['Pluck', [u('pluck_002')]], ['Glass', [u('glass_004')]],
  ]),
  one('bid-qahwa', 'قهوة', [
    ['Darbuka', [dum(0), tak(0.17), tak(0.26, 0.8), dum(0.36, 1.1)]],
    ['Slam and drum', [hit('place-1', 260, 0, 0.7), n('dum', 0.02, 0.8, 5)]],
    ['Heavy card', [hit('place-1', 260, 0, 0.7)]],
    ['low drum', [n('dum')]],
    ['Chips and slap', [c('chips-collide-1'), c('card-place-1', 0.28, 0.7), u('drop_001', 0.28, 0.5, 0.6)]], ['Coffee cups', [u('glass_001'), u('glass_003', 0.14, 1.1), u('glass_001', 0.3, 1.25)]], ['Low thud', [u('bong_001', 0, 0.7)]],
  ]),
  one('card-pick', 'Choosing a card in قيدها', [
    ['Raw', [c('card-slide-2')]],
    ['Paper', [paper('slide-2', 1.15, 50, 0, 50)]],
    ['Clean', [hit('place-2', 60)]],
    ['click', [n('click_2')]],
    ['Tap', [c('card-place-2', 0, 1.3)]], ['Slide', [c('card-slide-3', 0, 1.3)]], ['Click', [u('select_002')]],
  ]),
  one('qayd-open', 'قيدها opens', [
    ['Raw', [c('card-fan-1')]],
    ['knock', [n('click_4')]], ['low note', notes([0.75], 0)],
    ['Pull out cards', [c('cards-pack-take-out-1')]], ['Fan', [c('card-fan-2')]], ['Question', [u('question_001')]],
  ]),
  one('qayd-win', 'قيدها was right', [
    ['Strings and darbuka', [...tune([4, 5, 7], 0.11), dum(0, 0.7), tak(0.22)]],
    ['Two notes up', notes([1, 1.5], 0.13)],
    ['Two firm cards', [hit('place-1', 120, 0, 0.9), hit('place-3', 200, 0.17, 0.8)]],
    ['deep bell', [n('ding_deep')]],
    ['Confirm', [u('confirmation_001')]], ['Slap and confirm', [c('card-place-1', 0, 0.8), u('confirmation_002', 0.16)]], ['Plucks up', run('pluck_001', UP, 0.11)],
  ]),
  one('qayd-fail', 'قيدها was wrong', [
    ['Strings down', tune([4, 1, 0], 0.17)],
    ['Two notes down', notes([0.84, 0.63], 0.17)],
    ['Pushed away', [hit('shove-4', 300, 0, 0.8)]],
    ['low buzz', [n('negative_sound2')]], ['falling', [n('negative_sound')]],
    ['Error', [u('error_004')]], ['Low error', [u('error_006', 0, 0.85)]], ['Plucks down', run('pluck_001', DOWN, 0.15)],
  ]),
  one('round-win', 'You win the round', [
    ['Hijaz up', [...tune([0, 1, 4, 5, 7], 0.1), pluck(12, 0.54), dum(0, 0.8), tak(0.4, 0.8), dum(0.54)]],
    ['Notes up', notes(UP, 0.13)],
    ['Cards gathered', [c('card-fan-1'), hit('place-1', 220, 0.62, 0.8)]],
    ['chimes', [n('chimes')]],
    ['Plucks up', run('pluck_001', UP, 0.12)], ['Chips', [c('chips-handle-1'), c('chips-stack-1', 0.4)]], ['Glass up', run('glass_002', UP, 0.12)], ['Confirm', [u('confirmation_003')]],
  ]),
  one('round-lose', 'You lose the round', [
    ['Hijaz down', tune([7, 5, 4, 1, 0], 0.16)],
    ['Notes down', notes(DOWN, 0.18)],
    ['Pushed away', [hit('shove-2', 300, 0, 0.75)]],
    ['low buzz', [n('negative_sound2')]],
    ['Plucks down', run('pluck_001', DOWN, 0.16)], ['Soft low', run('pluck_002', [0.8, 0.6], 0.2)], ['Cards dropped', [c('card-shove-1', 0, 0.8), c('card-place-4', 0.3, 0.7)]],
  ]),
  one('kaboot', 'كبوت for you', [
    ['Darbuka and strings', [dum(0), tak(0.14), tak(0.21), dum(0.32), ...tune([0, 1, 4, 5, 7, 8, 10], 0.08, 0.34), pluck(0, 0.94), pluck(7, 0.96), pluck(12, 0.98), dum(0.94, 1.1)]],
    ['Notes and chimes', [...notes(UP4, 0.1), n('chimes', 0.4)]],
    ['Four slams', [hit('place-1', 110), hit('place-3', 110, 0.15), hit('place-2', 110, 0.3), hit('place-1', 300, 0.48, 0.7)]],
    ['slam and notes', [hit('place-1', 300, 0, 0.7, 0.5), ...notes(UP4, 0.1, 0.22)]],
    ['Slap and plucks', [c('card-place-1', 0, 0.7), u('drop_001', 0, 0.5, 0.7), ...run('pluck_001', UP4, 0.09, 0.25)]], ['Chips rain', [c('chips-collide-1'), c('chips-collide-3', 0.2), c('chips-handle-6', 0.4), u('confirmation_001', 0.5)]], ['Glass up', run('glass_002', [1, 1.26, 1.5, 2, 2.5], 0.09)],
  ]),
  one('kaboot-lose', 'كبوت against you', [
    ['Low string and darbuka', [dum(0, 1, 0.8), pluck(1, 0.05, 1, 0.38), pluck(0, 0.35), pluck(-12, 0.35), dum(0.35, 1, 0.7)]],
    ['Low notes', notes([0.67, 0.56, 0.5], 0.2)],
    ['Heavy card', [hit('place-1', 300, 0, 0.62)]],
    ['deep buzz', [n('negative_sound2', 0, 0.7)]], ['slam and drum', [hit('place-1', 300, 0, 0.62), n('dum', 0.02, 0.7, 5)]],
    ['Slap and thud', [c('card-place-2', 0, 0.6), u('bong_001', 0.05, 0.5)]], ['Low error', [u('error_006', 0, 0.6)]], ['Plucks down', run('pluck_002', [0.8, 0.67, 0.5], 0.17)],
  ]),
  one('match-win', 'You win the match', [
    ['Full celebration', [dum(0), tak(0.16), tak(0.48), dum(0.64), tak(0.96), dum(1.28), tak(1.44), tak(1.6), tak(1.68), dum(1.76, 1.1), ...tune([7, 8, 7, 5, 4, 5, 7, 8, 10], 0.18), pluck(0, 1.76), pluck(7, 1.78), pluck(12, 1.8)]],
    ['Notes and chimes', [...notes([1, 1.26, 1.5, 1.5, 2], 0.15), n('chimes', 0.6)]],
    ['Spread and slam', [c('card-fan-1'), c('card-fan-1', 0.35, 1.1), hit('place-1', 300, 1, 0.7)]],
    ['long note', [n('alarm2')]],
    ['Plucks and chips', [...run('pluck_001', UP4, 0.13), c('chips-handle-3', 0.5, 1, 0.7), u('confirmation_001', 0.62, 1, 0.7)]], ['Glass and chips', [...run('glass_002', UP4, 0.13), c('chips-collide-2', 0.55)]], ['Confirm twice', [u('confirmation_001'), u('confirmation_001', 0.3, 1.26)]],
  ]),
  one('match-lose', 'You lose the match', [
    ['Slow Hijaz down', [...tune([7, 5, 4, 1, 0], 0.26), dum(0, 0.6, 0.8), dum(1.04, 0.7, 0.75)]],
    ['Slow notes down', notes([1, 0.84, 0.67, 0.5], 0.24)],
    ['Cards put away', [hit('shove-2', 300, 0, 0.75), hit('shove-4', 300, 0.4, 0.68)]],
    ['Slow plucks down', run('pluck_001', [0.84, 0.67, 0.56, 0.42], 0.22)], ['Low thud', [u('bong_001', 0, 0.55)]], ['Cards away', [c('card-shuffle', 0, 0.85)]],
  ]),
];
