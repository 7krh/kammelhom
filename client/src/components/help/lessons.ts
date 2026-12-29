import type { Card, Rank, Suit } from '@kammelhom/engine';
import { dir } from '../../i18n';
import type { TablePosition } from '../table/ThrownCard';

/** The moving examples of كيف تلعب. One small rug, 1200 by 820; every row of the text has its own short scene on it. Times in ms. */
export const LESSON_W = 1200;
export const LESSON_H = 820;
export const MIDDLE = { x: 600, y: 385 };
export const CARD_W = 178;

export interface Spot { x: number; y: number; r?: number; s?: number }
type Move = Spot & { at: number; gone?: boolean };

export interface CardPiece {
  kind: 'card';
  /** Null: its back is up. */
  card: Card | null;
  at: number;
  to: Spot;
  from: Spot;
  /** In somebody's open hand before it is played, so it is seen from the start. */
  held?: boolean;
  turnsUp?: boolean;
  shadeAt?: number;
  moves?: Move[];
  z?: number;
}
export interface PlatePiece {
  kind: 'plate';
  look: 'sun' | 'hokm' | 'ashkal' | 'double' | 'bone' | 'right' | 'wrong' | 'dealer';
  word?: string;
  suit?: Suit;
  num?: string;
  at: number;
  to: Spot;
  from?: Spot;
  moves?: Move[];
  /** Pieces of leather and felt fly up where it lands. */
  burst?: boolean;
}
export type Piece = CardPiece | PlatePiece;
export interface Lesson {
  pieces: Piece[];
  /** Whose place lights up, and when. */
  lights?: [TablePosition, number][];
  /** Seen from higher up, with everybody's place. */
  far?: boolean;
}

const SEAT: Record<TablePosition, Spot> = {
  bottom: { x: 600, y: 900 },
  right: { x: 1200, y: 385 },
  top: { x: 600, y: -110 },
  left: { x: 0, y: 385 },
};
const PILE: Record<TablePosition, Spot> = {
  bottom: { x: 830, y: 650, r: 4 },
  right: { x: 985, y: 530, r: -84 },
  top: { x: 380, y: 120, r: 3 },
  left: { x: 215, y: 250, r: 94 },
};
const SUITS = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' } as const;

/** 'S10' is the ten of spades. The id is not a table's, so no card of a running match starts from here. */
const cardOf = (code: string): Card => {
  const suit = SUITS[code[0] as keyof typeof SUITS];
  return { id: `lesson-${code}`, suit, rank: code.slice(1) as Rank };
};
/** Turned like at the table, but further apart, so a beginner can read all four. */
const SLOT: Record<TablePosition, Spot> = {
  bottom: { x: 594, y: 522, r: 6 },
  right: { x: 822, y: 380, r: -81 },
  top: { x: 600, y: 254, r: 6 },
  left: { x: 376, y: 392, r: 99 },
};
const slot = (seat: TablePosition): Spot => SLOT[seat];

/** A card thrown by another player. */
const thrown = (seat: TablePosition, code: string, at: number, moves?: Move[]): CardPiece => ({
  kind: 'card',
  card: cardOf(code),
  at,
  to: slot(seat),
  from: { ...SEAT[seat], r: slot(seat).r! + 80, s: 0.5 },
  turnsUp: true,
  moves,
  z: 40 + at / 100,
});

const place = (i: number, count: number): Spot => {
  const off = i - (count - 1) / 2;
  const gap = Math.min(125, 760 / count);
  return { x: 600 + off * gap, y: 790 + off * off * 2.2, r: off * 2.6 };
};

/** My open hand. `plays` throws cards out of it and the others close the gap; `shut` lie in the shade, because they may not be played. */
const hand = (codes: string[], plays: { code: string; at: number; moves?: Move[] }[] = [], shut: string[] = [], shutAt = 0): CardPiece[] =>
  codes.map((code, i) => {
    const from = place(i, codes.length);
    const play = plays.find((p) => p.code === code);
    if (play) return { kind: 'card', card: cardOf(code), at: play.at, from, to: slot('bottom'), held: true, moves: play.moves, z: 40 + play.at / 100 };
    const gone = (when: number) => plays.filter((p) => p.at <= when).map((p) => codes.indexOf(p.code));
    return {
      kind: 'card',
      card: cardOf(code),
      at: 0,
      from,
      to: from,
      held: true,
      shadeAt: shut.includes(code) ? shutAt : undefined,
      moves: plays.map(({ at }) => ({ at: at + 60, ...place(i - gone(at).filter((n) => n < i).length, codes.length - gone(at).length) })),
      z: 80 + i,
    };
  });

/** The strongest card rises, then the trick goes to whoever won it. */
const won = (by: TablePosition, seat: TablePosition, at: number): Move[] => [
  ...(by === seat ? [{ ...slot(seat), s: 1.12, at }] : []),
  { ...MIDDLE, r: PILE[by].r, s: 0.9, at: at + 900 },
  { ...PILE[by], s: 0.42, at: at + 1100, gone: true },
];
const rises = (seat: TablePosition, at: number): Move[] => [{ ...slot(seat), s: 1.14, at }];

/** The seal falls in the middle, then goes up into the corner to show what is played. */
const bought = (look: 'sun' | 'hokm', at = 150, suit: Suit = 'hearts'): PlatePiece => ({
  kind: 'plate',
  look,
  word: look === 'sun' ? 'صن' : 'حكم',
  suit: look === 'hokm' ? suit : undefined,
  at,
  to: { ...MIDDLE, r: -5, s: 1 },
  from: SEAT.bottom,
  burst: true,
  moves: [{ x: 215, y: 118, r: -5, s: 0.56, at: at + 1150 }],
});
/** It lies there from the start. */
const isTrump: PlatePiece = { kind: 'plate', look: 'hokm', word: 'حكم', suit: 'hearts', at: -1000, to: { x: 215, y: 118, r: -5, s: 0.56 } };

/** Cards laid out in a row on the rug, one after another, from my place. */
const row = (codes: string[], at: number, y = MIDDLE.y, gap = 125, moves?: (i: number) => Move[]): CardPiece[] =>
  codes.map((code, i) => {
    const off = i - (codes.length - 1) / 2;
    return {
      kind: 'card',
      card: cardOf(code),
      at: at + i * 130,
      to: { x: 600 + off * gap, y: y + Math.abs(off) * 3, r: off * 1.6 + (i % 2 ? 0.8 : -0.8) },
      from: { ...SEAT.bottom, r: 40, s: 0.9 },
      moves: moves?.(i),
      z: 40 + i,
    };
  });

const score = (word: string, look: 'sun' | 'hokm', num: string, at: number, to: Spot, burst = false): PlatePiece => ({
  kind: 'plate', look: look === 'sun' ? 'ashkal' : 'hokm', word, num, at, to: { r: look === 'sun' ? 3 : -3, s: 0.72, ...to }, from: { x: to.x, y: to.y - 200 }, burst,
});
/** What it is worth in حكم and in صن. */
const worth = (hokm: number, sun: number, at: number): PlatePiece[] => [
  score('حكم', 'hokm', `${hokm}`, at, { x: 375, y: 665 }),
  score('صن', 'sun', `${sun}`, at + 220, { x: 825, y: 665 }),
];
const bone = (num: string, at: number, to: Spot, moves?: Move[]): PlatePiece => ({ kind: 'plate', look: 'bone', num, at, to, moves });

/** The pack in the middle, dealt like at the table: 3, 2, the card on the rug, then the buyer takes it and all go up to 8. */
const dealt = (): Piece[] => {
  const order: TablePosition[] = ['bottom', 'right', 'top', 'left'];
  const mine = ['S10', 'HK', 'C9', 'DA', 'S7', 'HJ', 'CQ', 'D8'];
  const ready = 3700;
  const back = (seat: TablePosition, i: number, at: number): CardPiece => {
    const off = (i - 3.5) * 30;
    const to = seat === 'top' ? { x: 600 - off, y: 42, r: 180 - off / 9 } : seat === 'right' ? { x: 1118, y: 385 - off, r: -90 - off / 9 } : { x: 82, y: 385 + off, r: 90 - off / 9 };
    return { kind: 'card', card: null, at, to: { ...to, s: 0.6 }, from: { ...MIDDLE, r: to.r! + 90 }, z: 50 + i };
  };
  const pieces: Piece[] = [0, 1, 2].map((i) => ({
    kind: 'card', card: null, at: 0, held: true, from: { x: 600 - i * 4, y: 385 - i * 4 }, to: { x: 600 - i * 4, y: 385 - i * 4 }, moves: i ? [{ x: 600, y: 385, at: ready + 500 + i * 200, gone: true }] : [{ x: 600, y: 385, at: ready + 1100, gone: true }], z: i,
  }));
  order.forEach((seat, turn) => {
    for (let i = 0; i < 8; i++) {
      const wave = i < 3 ? 250 + turn * 190 : i < 5 ? 1150 + turn * 190 : ready + 250 + turn * 190;
      const at = wave + (i % 3) * 45;
      if (seat !== 'bottom') pieces.push(back(seat, i, at));
      else if (i < 7)
        pieces.push({ kind: 'card', card: cardOf(mine[i]), at, to: place(i, i < 5 ? 5 : 8), from: MIDDLE, turnsUp: true, moves: i < 5 ? [{ ...place(i, 8), at: ready - 40 }] : undefined, z: 80 + i });
    }
  });
  // The card on offer, which I buy
  pieces.push({ kind: 'card', card: cardOf(mine[7]), at: 2150, to: { ...MIDDLE, r: 3 }, from: MIDDLE, turnsUp: true, moves: [{ ...place(7, 8), at: ready }], z: 90 });
  return pieces;
};

/** The same four cards twice: the trump takes them in حكم, the ace in صن. */
const sameCards = (look: 'sun' | 'hokm'): Lesson => {
  const by = look === 'hokm' ? 'bottom' : 'right';
  return {
    pieces: [
      bought(look),
      ...hand(['C9', 'H7', 'D8', 'CJ'], [{ code: 'H7', at: 3100, moves: by === 'bottom' ? rises('bottom', 3900) : undefined }]),
      thrown('right', 'SA', 1500, by === 'right' ? rises('right', 3900) : undefined),
      thrown('top', 'SK', 2000),
      thrown('left', 'S10', 2500),
    ],
    lights: [[by, 3900]],
  };
};

/** The ranks from the strongest to the weakest, the way the page is read. In the trump suit the J and the 9 jump to the front. */
const RANKS = ['A', '10', 'K', 'Q', 'J', '9', '8', '7'];
const strength = (suit: 'S' | 'H', trump: boolean): Lesson => {
  const way = dir() === 'rtl' ? -1 : 1;
  const at = (i: number): Spot => ({ x: 600 + way * (i - 3.5) * 133, y: 345, r: (i % 2 ? 1 : -1) * 1.4 });
  const order = trump ? ['J', '9', 'A', '10', 'K', 'Q', '8', '7'] : RANKS;
  const worths = trump ? [20, 14, 11, 10, 4, 3, 0, 0] : [11, 10, 4, 3, 2, 0, 0, 0];
  return {
    pieces: [
      ...RANKS.map((rank, i): CardPiece => {
        const now = order.indexOf(rank);
        const jumps = trump && (rank === 'J' || rank === '9');
        const when = rank === 'J' ? 1900 : 2500;
        return {
          kind: 'card',
          card: cardOf(suit + rank),
          at: 150 + i * 110,
          to: at(i),
          from: { ...SEAT.bottom, r: 40, s: 0.9 },
          moves: !trump ? undefined
            : jumps ? [{ ...at(i), y: 170, s: 1.12, at: when }, { ...at(now), y: 170, s: 1.12, at: when + 240 }, { ...at(now), at: when + 520 }]
              : now !== i ? [{ ...at(rank === '8' || rank === '7' ? i : i + 1), at: 2140 }, { ...at(now), at: 2740 }] : undefined,
          z: 50 + way * now,
        };
      }),
      ...worths.map((n, i) => bone(`${n}`, (trump ? 3300 : 1500) + i * 60, { x: at(i).x, y: 560, s: 0.62 })),
    ],
  };
};

/** Left begins and I am next, so the cards I may not play lie in the shade. */
const mayPlay = (begins: string, codes: string[], good: string[], others: [string, string], trump: boolean): Lesson => ({
  pieces: [
    ...(trump ? [isTrump] : []),
    thrown('left', begins, 350),
    ...hand(codes, [{ code: good[0], at: 2300, moves: rises('bottom', 4000) }], codes.filter((c) => !good.includes(c)), 1050),
    thrown('right', others[0], 2850),
    thrown('top', others[1], 3300),
  ],
  lights: [['bottom', 4000]],
});

const project = (codes: string[], hokm: number, sun: number, y = 370): Lesson => ({
  pieces: [...row(codes, 200, y, codes.length > 4 ? 140 : 150), ...worth(hokm, sun, 500 + codes.length * 130)],
});

/** Two heaps of won cards with what they count. */
const heap = (x: number, r: number, cards: number, moves?: Move[]): CardPiece[] =>
  Array.from({ length: cards }, (_, i) => ({
    kind: 'card', card: null, at: 150 + i * 70, to: { x: x + (i % 3) * 9, y: 350 - i * 7, r: r + ((i * 37) % 11) - 5, s: 0.9 }, from: { x, y: 900 }, moves, z: 40 + i,
  }));

const TRICKS: TablePosition[] = ['left', 'bottom', 'right', 'top'];

export const LESSONS: Record<string, () => Lesson> = {
  idea: () => ({
    far: true,
    lights: [['bottom', 300], ['top', 520], ['left', 1300], ['right', 1520]],
    pieces: [{ kind: 'plate', look: 'ashkal', num: '152', at: 2200, to: { ...MIDDLE, r: -4, s: 1.25 }, from: { x: 600, y: 200 }, burst: true }],
  }),
  deal: () => ({ pieces: dealt() }),
  hokm: () => sameCards('hokm'),
  sun: () => sameCards('sun'),
  ashkal: () => ({
    pieces: [
      { kind: 'plate', look: 'dealer', word: 'الموزع', at: -1000, to: { x: 905, y: 600, r: -3 } },
      { kind: 'card', card: cardOf('DK'), at: 200, to: { ...MIDDLE, y: 340, r: 3 }, from: MIDDLE, turnsUp: true, moves: [{ x: 600, y: 70, r: 183, s: 0.8, at: 2500 }], z: 40 },
      ...hand(['S9', 'HA', 'C10', 'DQ', 'C7']),
      { kind: 'plate', look: 'ashkal', word: 'أشكل', at: 1000, to: { x: 600, y: 545, r: -5, s: 0.85 }, from: SEAT.bottom, burst: true },
    ],
    lights: [['top', 2750]],
  }),
  double: () => ({
    pieces: [
      { kind: 'plate', look: 'hokm', word: 'حكم', suit: 'hearts', at: 200, to: { x: 480, y: 520, r: -5, s: 0.9 }, from: SEAT.bottom },
      bone('16', 700, { x: 820, y: 530, s: 0.95 }, [{ x: 820, y: 530, s: 0.4, at: 2050, gone: true }]),
      { kind: 'plate', look: 'double', word: 'دبل', at: 1500, to: { x: 620, y: 260, r: 5, s: 0.95 }, from: SEAT.right, burst: true },
      bone('32', 2150, { x: 820, y: 530, s: 1.25 }),
    ],
    lights: [['bottom', 200], ['right', 1500]],
  }),
  plain: () => strength('S', false),
  trump: () => strength('H', true),
  follow: () => mayPlay('CK', ['S9', 'CA', 'HQ', 'C7', 'D10'], ['CA', 'C7'], ['C9', 'C10'], false),
  ruff: () => mayPlay('CA', ['S9', 'H9', 'DQ', 'H7', 'D10'], ['H9', 'H7'], ['C8', 'C10'], true),
  higher: () => mayPlay('HQ', ['H8', 'S9', 'HA', 'DQ', 'C7'], ['HA'], ['H7', 'H10'], true),
  trick: () => {
    const first = ['D9', 'D8', 'DK'];
    const last = ['S8', 'S7', 'SQ'];
    const order: TablePosition[] = ['right', 'top', 'left'];
    return {
      pieces: [
        ...order.map((seat, i) => thrown(seat, first[i], 250 + i * 420, won('bottom', seat, 2300))),
        ...hand(['DA', 'SA'], [{ code: 'DA', at: 1600, moves: won('bottom', 'bottom', 2300) }, { code: 'SA', at: 3950, moves: rises('bottom', 6000) }]),
        ...order.map((seat, i) => thrown(seat, last[i], 4450 + i * 420)),
        bone('+10', 6400, { x: 820, y: 600, s: 1.2 }),
      ],
      lights: [['bottom', 2300], ['bottom', 6000]],
    };
  },
  strongest: () => ({
    pieces: [
      ...['C7', 'C8', 'C9'].map((code, i): CardPiece => ({
        kind: 'card', card: cardOf(code), at: 250 + i * 130, to: { x: 690 + i * 118, y: 228, r: (i - 1) * 2 }, from: { ...SEAT.right, r: 80, s: 0.5 }, turnsUp: true, shadeAt: 2300, z: 40 + i,
      })),
      ...['H10', 'HJ', 'HQ', 'HK'].map((code, i): CardPiece => ({
        kind: 'card', card: cardOf(code), at: 1100 + i * 130, to: { x: 330 + i * 118, y: 520 - i * 2, r: (i - 1.5) * 2 }, from: { ...SEAT.bottom, r: 40, s: 0.9 }, moves: [{ x: 330 + i * 118, y: 480, r: (i - 1.5) * 2, s: 1.1, at: 2350 }], z: 50 + i,
      })),
    ],
    lights: [['bottom', 2350]],
  }),
  sira: () => project(['D9', 'D10', 'DJ'], 2, 4),
  fifty: () => project(['C10', 'CJ', 'CQ', 'CK'], 5, 10),
  hundred: () => project(['S10', 'SJ', 'SQ', 'SK', 'SA'], 10, 20),
  aces: () => project(['SA', 'HA', 'CA', 'DA'], 10, 40),
  baloot: () => ({ pieces: [isTrump, ...row(['HK', 'HQ'], 300, 370, 165), bone('+2', 1200, { x: 600, y: 640, s: 1.3 })] }),
  worth: () => ({ pieces: [score('حكم', 'hokm', '16', 200, { x: 600, y: 250, s: 1 }), score('صن', 'sun', '26', 700, { x: 600, y: 510, s: 1.1 })] }),
  fail: () => ({
    pieces: [
      ...heap(340, -8, 3, [{ x: 830, y: 330, r: 12, s: 0.9, at: 2700 }]),
      ...heap(830, 5, 5),
      { kind: 'plate', look: 'hokm', word: 'حكم', suit: 'hearts', at: 700, to: { x: 340, y: 130, r: -4, s: 0.6 }, from: SEAT.bottom },
      bone('6', 1200, { x: 340, y: 610, s: 1.2 }, [{ x: 340, y: 610, s: 0.5, at: 2700, gone: true }]),
      bone('10', 1400, { x: 840, y: 610, s: 1.2 }, [{ x: 840, y: 610, s: 0.5, at: 2900, gone: true }]),
      bone('16', 3050, { x: 840, y: 610, s: 1.5 }),
    ],
  }),
  kaboot: () => ({
    pieces: [
      ...Array.from({ length: 8 }, (_, i): CardPiece => ({
        kind: 'card', card: null, at: 200 + i * 210, to: { x: 285 + i * 90, y: 300 + (i % 2) * 14, r: (i % 2 ? 5 : -4) + i, s: 0.85 }, from: { ...SEAT[TRICKS[i % 4]], r: 70, s: 0.5 }, z: 40 + i,
      })),
      score('حكم', 'hokm', '25', 2250, { x: 375, y: 610 }, true),
      score('صن', 'sun', '44', 2600, { x: 825, y: 610 }, true),
    ],
    lights: [['bottom', 2250], ['top', 2250]],
  }),
  qayd: () => ({
    pieces: [
      // Spades are asked for and right throws a diamond; then a spade comes out of the same hand
      ...hand(['C8', 'SK', 'HQ'], [{ code: 'SK', at: 250, moves: [{ ...PILE.left, s: 0.42, at: 2300, gone: true }] }]),
      thrown('right', 'D8', 750, [{ x: 480, y: 385, r: -4, s: 1.05, at: 3700 }]),
      thrown('top', 'S7', 1200, [{ ...PILE.left, s: 0.42, at: 2300, gone: true }]),
      thrown('left', 'SA', 1650, [{ ...PILE.left, s: 0.42, at: 2300, gone: true }]),
      { ...thrown('right', 'SQ', 2900, [{ x: 720, y: 385, r: 5, s: 1.05, at: 3700 }]), z: 70 },
      { kind: 'plate', look: 'right', at: 4300, to: { x: 606, y: 545, s: 0.9 }, burst: true },
    ],
    lights: [['bottom', 4300]],
  }),
  sawa: () => ({
    pieces: [
      ...['HA', 'H10', 'HK', 'HQ'].map((code, i): CardPiece => ({
        kind: 'card', card: cardOf(code), at: 900 + i * 60, held: true, from: place(i, 4), to: { x: 600 + (i - 1.5) * 150, y: 400 + Math.abs(i - 1.5) * 8, r: (i - 1.5) * 5 }, z: 40 + i,
      })),
      { kind: 'plate', look: 'ashkal', word: 'سوا', at: 1700, to: { x: 600, y: 670, r: -4, s: 0.75 }, from: SEAT.bottom },
    ],
    lights: [['bottom', 1700]],
  }),
  ekka: () => ({
    pieces: [
      isTrump,
      // The ace has gone, so the ten is the strongest one left
      { kind: 'card', card: cardOf('SA'), at: -1000, to: { ...MIDDLE, r: 6 }, from: MIDDLE, moves: [{ ...PILE.left, s: 0.42, at: 900, gone: true }], z: 40 },
      ...hand(['C9', 'S10', 'D7'], [{ code: 'S10', at: 1700 }]),
      { kind: 'plate', look: 'ashkal', word: 'إكة', at: 2300, to: { x: 850, y: 300, r: 5, s: 0.7 }, from: SEAT.bottom, burst: true },
    ],
    lights: [['bottom', 2300]],
  }),
};

/** When the last thing of a scene has happened. */
export const lengthOf = ({ pieces, lights = [] }: Lesson): number =>
  Math.max(...pieces.flatMap((p) => [p.at, ...(p.moves ?? []).map((m) => m.at)]), ...lights.map(([, at]) => at)) + 700;
