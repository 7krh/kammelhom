import { HOKM_TRUMP_ABNAT, HOKM_TRUMP_STRENGTH, RANKS, SUITS, SUN_ABNAT, SUN_STRENGTH } from './deck.js';
import { detectProjects, projectComparisonAbnat, projectGamePoints } from './projects.js';
import { type Card, type GameMode, type RoundState, type Seat, type Suit, partnerOf, teamOf } from './types.js';

/**
 * Thinking ahead: deal the cards a player has not seen in many likely ways, play each one to the end and
 * keep the choice that does best on average. It works from the player's own view of the round only.
 *
 * As in sawa.ts a hand is one 32-bit set: 8 bits per suit, from the weakest card to the strongest.
 */
interface Contract {
  mode: GameMode;
  trumpSuit: Suit | null;
  closed: boolean;
  buyer: Seat;
  double: number;
  /** What the projects on show bring each team (seats 0 and 2, seats 1 and 3): for making it, and in points. */
  projectAbnat: [number, number];
  projectPoints: [number, number];
}

type Rng = () => number;

const ALL = -1;
const suitSet = (suit: number): number => 0xff << (suit * 8);
const top = (set: number): number => 31 - Math.clz32(set);
const low = (set: number): number => 31 - Math.clz32(set & -set);
const upTo = (card: number): number => (2 << card) - 1;
function count(set: number): number {
  let n = 0;
  for (; set; set &= set - 1) n++;
  return n;
}

/** Numbers for the cards of one contract. */
function numbering(mode: GameMode, trumpSuit: Suit | null) {
  const trump = mode === 'hokm' && trumpSuit ? SUITS.indexOf(trumpSuit) : -1;
  const abnat = new Array<number>(32);
  SUITS.forEach((_, s) => {
    for (const rank of RANKS) {
      abnat[s * 8 + (s === trump ? HOKM_TRUMP_STRENGTH : SUN_STRENGTH)[rank]] = (s === trump ? HOKM_TRUMP_ABNAT : SUN_ABNAT)[rank];
    }
  });
  const numberOf = (card: Card): number => {
    const s = SUITS.indexOf(card.suit);
    return s * 8 + (s === trump ? HOKM_TRUMP_STRENGTH : SUN_STRENGTH)[card.rank];
  };
  return { trump, trumps: trump < 0 ? 0 : suitSet(trump), abnat, numberOf };
}
type Numbering = ReturnType<typeof numbering>;

const setOf = (cards: Card[], { numberOf }: Numbering): number => cards.reduce((set, c) => set | (1 << numberOf(c)), 0);

/** Same rules as `getLegalCards`. */
function legal(hand: number, seat: number, lead: number, best: number, bestSeat: number, n: Numbering, closed: boolean): number {
  if (lead < 0) return (closed && hand & ~n.trumps) || hand;
  const follow = hand & suitSet(lead);
  const higher = hand & suitSet(best >> 3) & ~upTo(best);
  if (follow) return (lead === n.trump && higher) || follow;
  if (n.trump < 0 || (bestSeat ^ seat) % 2 === 0) return hand;
  return (best >> 3 === n.trump ? higher : hand & n.trumps) || hand;
}

const beats = (card: number, best: number, trump: number): boolean =>
  card >> 3 === best >> 3 ? card > best : card >> 3 === trump;

/** The card worth least to its owner: few points, no trump, no winner, not the last guard of a 10. */
function cheapest(options: number, hand: number, out: number, n: Numbering): number {
  let pick = -1;
  let least = Infinity;
  for (let left = options; left; left &= left - 1) {
    const card = low(left);
    const suit = card >> 3;
    let worth = n.abnat[card] * 2 + (card & 7);
    if (suit === n.trump) worth += 40;
    if (!(out & suitSet(suit) & ~upTo(card))) worth += 24;
    const ten = 1 << (suit * 8 + 6);
    if (suit !== n.trump && hand & ten && card & 7 && 1 << card !== ten && count(hand & suitSet(suit)) === 2) worth += 9;
    if (worth < least) [pick, least] = [card, worth];
  }
  return pick;
}

/** A quick, sensible card for playing a deal to its end. `out` are the cards of the others. */
function quickCard(
  hand: number, seat: number, played: number, table: number, lead: number, best: number, bestSeat: number,
  out: number, buyer: number, n: Numbering, closed: boolean
): number {
  const options = legal(hand, seat, lead, best, bestSeat, n, closed);
  if (!(options & (options - 1))) return low(options);
  const outTrumps = out & n.trumps;

  if (lead < 0) {
    const trumps = options & n.trumps;
    if (trumps && outTrumps && (seat ^ buyer) % 2 === 0 && top(trumps) > top(outTrumps)) return top(trumps);
    let master = -1;
    for (let suit = 0; suit < 4; suit++) {
      const mine = options & suitSet(suit);
      if (!mine || suit === n.trump) continue;
      const theirs = out & suitSet(suit);
      if (theirs ? top(mine) > top(theirs) : !outTrumps) {
        if (master < 0 || n.abnat[top(mine)] > n.abnat[master]) master = top(mine);
      }
    }
    return master >= 0 ? master : cheapest(options, hand, out, n);
  }

  const isLast = played === 3;
  if ((bestSeat ^ seat) % 2 === 0) {
    const isSafe = isLast || (!(out & suitSet(best >> 3) & ~upTo(best)) && (best >> 3 === n.trump || !outTrumps));
    if (isSafe) {
      let feed = -1;
      for (let left = options & ~n.trumps; left; left &= left - 1) {
        const card = low(left);
        const isMaster = !(out & suitSet(card >> 3) & ~upTo(card));
        if ((!isMaster || card >> 3 === lead) && n.abnat[card] >= 3 && (feed < 0 || n.abnat[card] > n.abnat[feed])) feed = card;
      }
      if (feed >= 0) return feed;
    }
    return cheapest(options, hand, out, n);
  }

  let winning = options & suitSet(best >> 3) & ~upTo(best);
  if (best >> 3 !== n.trump) winning |= options & n.trumps;
  if (!winning) return cheapest(options, hand, out, n);
  if (isLast) {
    // Nobody can take it back: bring the points in, but keep a sure winner for later
    let pick = low(winning);
    for (let left = winning; left; left &= left - 1) {
      const card = low(left);
      const isMaster = !(out & suitSet(card >> 3) & ~upTo(card));
      if (card >> 3 !== n.trump && !isMaster && n.abnat[card] > n.abnat[pick]) pick = card;
    }
    return pick;
  }
  const suited = winning & suitSet(lead);
  if (suited) {
    const high = top(suited);
    if (!(out & suitSet(lead) & ~upTo(high))) return high;
    // It can still be beaten: only worth it when it costs little
    return table >= 10 || n.abnat[low(suited)] < 10 ? low(suited) : cheapest(options, hand, out, n);
  }
  return low(winning);
}

/** The finished round as points for seats 0 and 2 minus points for seats 1 and 3. */
function result(abnat: [number, number], tricks: [number, number], c: Contract): number {
  const buyer = c.buyer % 2;
  const sign = buyer === 0 ? 1 : -1;
  const base = c.mode === 'hokm' ? 16 : 26;
  const projects = c.projectPoints[0] + c.projectPoints[1];
  for (const team of [0, 1]) {
    if (tricks[team] === 8) return (team === 0 ? 1 : -1) * ((c.mode === 'hokm' ? 25 : 44) * c.double + c.projectPoints[team]);
  }
  const scale = c.mode === 'sun' ? 2 : 1;
  const made = abnat[buyer] * scale + c.projectAbnat[buyer] - abnat[1 - buyer] * scale - c.projectAbnat[1 - buyer];
  // A little for every point of the cards, so equal results still prefer the better play
  const edge = (abnat[0] - abnat[1]) / 100;
  if (made < 0) return -sign * (base * c.double + projects) + edge;
  if (c.double > 1) return sign * (base * c.double + projects) + edge;
  return ((abnat[0] - abnat[1]) * base) / (abnat[0] + abnat[1]) + c.projectPoints[0] - c.projectPoints[1] + edge;
}

/** Plays the hands to the end. The arrays are used up. */
function playOut(
  hands: number[], c: Contract, n: Numbering, first: number,
  abnat: [number, number], tricks: [number, number],
  trick: { seat: number; card: number }[]
): number {
  let leader = trick.length ? trick[0].seat : first;
  let played = 0;
  let table = 0;
  let lead = -1;
  let best = -1;
  let bestSeat = leader;
  const put = (seat: number, card: number) => {
    if (lead < 0) lead = card >> 3;
    if (best < 0 || beats(card, best, n.trump)) [best, bestSeat] = [card, seat];
    table += n.abnat[card];
    played++;
  };
  for (const p of trick) put(p.seat, p.card);

  for (;;) {
    while (played < 4) {
      const seat = (leader + played) % 4;
      const others = hands[(seat + 1) % 4] | hands[(seat + 2) % 4] | hands[(seat + 3) % 4];
      const card = quickCard(hands[seat], seat, played, table, lead, best, bestSeat, others, c.buyer, n, c.closed);
      hands[seat] &= ~(1 << card);
      put(seat, card);
    }
    const team = bestSeat % 2;
    tricks[team]++;
    abnat[team] += table;
    leader = bestSeat;
    [played, table, lead, best] = [0, 0, -1, -1];
    if (!hands[leader]) {
      abnat[team] += 10;
      return result(abnat, tricks, c);
    }
  }
}

/** Deals `unseen` to the other seats: the known cards first, then those that few of them can have. */
function deal(
  unseen: number[], hands: number[], room: number[], may: number[], rng: Rng
): number[] | null {
  for (let attempt = 0; attempt < 12; attempt++) {
    // Rules may have been broken, so after some tries what the plays gave away is ignored
    const strict = attempt < 9;
    const cards = [...unseen];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    const seatsFor = (card: number) => [0, 1, 2, 3].filter((s) => room[s] > 0 && (!strict || (may[s] >>> card) & 1));
    if (strict) cards.sort((a, b) => seatsFor(a).length - seatsFor(b).length);
    const world = [...hands];
    const left = [...room];
    let isDone = true;
    for (const card of cards) {
      let slots = 0;
      for (let s = 0; s < 4; s++) if (left[s] > 0 && (!strict || (may[s] >>> card) & 1)) slots += left[s];
      if (!slots) {
        isDone = false;
        break;
      }
      let at = Math.floor(rng() * slots);
      for (let s = 0; s < 4; s++) {
        if (left[s] <= 0 || (strict && !((may[s] >>> card) & 1))) continue;
        if (at < left[s]) {
          world[s] |= 1 << card;
          left[s]--;
          break;
        }
        at -= left[s];
      }
    }
    if (isDone) return world;
  }
  return null;
}

/** What each player's cards so far say about the ones still in their hand. */
function couldHold(round: RoundState, n: Numbering): number[] {
  const may = [ALL, ALL, ALL, ALL];
  const tricks = [...round.completedTricks.map((t) => t.plays), round.currentTrick];
  for (const plays of tricks) {
    if (plays.length === 0) continue;
    const lead = SUITS.indexOf(plays[0].card.suit);
    let best = n.numberOf(plays[0].card);
    let bestSeat = plays[0].seat;
    for (const { seat, card } of plays.slice(1)) {
      const number = n.numberOf(card);
      const suit = number >> 3;
      const higherTrumps = n.trumps & ~upTo(best);
      if (suit !== lead) {
        may[seat] &= ~suitSet(lead);
        if (n.trump >= 0 && suit !== n.trump && (bestSeat ^ seat) % 2) {
          may[seat] &= best >> 3 === n.trump ? ~higherTrumps : ~n.trumps;
        }
      }
      if (suit === n.trump && best >> 3 === n.trump && number < best && (lead === n.trump || (bestSeat ^ seat) % 2)) {
        may[seat] &= ~higherTrumps;
      }
      if (beats(number, best, n.trump)) [best, bestSeat] = [number, seat];
    }
  }
  return may;
}

const others = (seat: Seat): Seat[] => ([0, 1, 2, 3] as Seat[]).filter((s) => s !== seat);

/** How each legal card does over `worlds` likely deals, added up. */
function tryCards(round: RoundState, seat: Seat, legalCards: Card[], worlds: number, rng: Rng): { card: Card; sum: number }[] {
  const n = numbering(round.mode!, round.trumpSuit);
  const plays = [...round.completedTricks.flatMap((t) => t.plays), ...round.currentTrick];
  const seen = setOf([...plays.map((p) => p.card), ...round.hands[seat]], n);

  const hands = [0, 0, 0, 0];
  hands[seat] = setOf(round.hands[seat], n);
  const room = [8, 8, 8, 8];
  for (const p of plays) room[p.seat]--;
  room[seat] = 0;
  let known = seen;
  const place = (s: Seat, cards: Card[]) => {
    for (const card of cards) {
      const bit = 1 << n.numberOf(card);
      if (s === seat || known & bit || room[s] <= 0) continue;
      hands[s] |= bit;
      known |= bit;
      room[s]--;
    }
  };
  // Everyone saw who took the floor card, and the projects on the table
  const buyer = round.buyerSeat!;
  if (round.floorCard) place(round.ashkalUsed ? partnerOf(buyer) : buyer, [round.floorCard]);
  for (const s of others(seat)) place(s, round.declaredProjects[s].flatMap((p) => p.cards));

  const unseen: number[] = [];
  for (let card = 0; card < 32; card++) if (!((known >>> card) & 1)) unseen.push(card);
  const may = couldHold(round, n);

  const contract: Contract = {
    mode: round.mode!,
    trumpSuit: round.trumpSuit,
    closed: round.hokmOpenMode === 'closed',
    buyer,
    double: typeof round.doubleLevel === 'number' ? round.doubleLevel : 8,
    projectAbnat: [0, 0],
    projectPoints: [0, 0],
  };
  // Before they are compared a player only knows their own
  const counted = round.projectsResolved ? round.winningProjects : round.declaredProjects[seat];
  for (const p of counted) {
    contract.projectAbnat[p.seat % 2] += projectComparisonAbnat(p, contract.mode);
    contract.projectPoints[p.seat % 2] += projectGamePoints(p, contract.mode);
  }
  const abnat: [number, number] = [0, 0];
  const tricks: [number, number] = [0, 0];
  for (const t of round.completedTricks) {
    abnat[t.winnerSeat % 2] += t.abnat;
    tricks[t.winnerSeat % 2]++;
  }
  const table = round.currentTrick.map((p) => ({ seat: p.seat, card: n.numberOf(p.card) }));

  const side = teamOf(seat) === 'us' ? 1 : -1;
  const options = legalCards.map((card) => ({ card, number: n.numberOf(card), sum: 0 }));
  for (let w = 0; w < worlds; w++) {
    const world = deal(unseen, hands, room, may, rng);
    if (!world) break;
    for (const o of options) {
      const copy = [...world];
      copy[seat] &= ~(1 << o.number);
      o.sum += side * playOut(copy, contract, n, seat, [...abnat], [...tricks], [...table, { seat, card: o.number }]);
    }
  }
  return options;
}

/** The legal card that does best over `worlds` likely deals. */
export function bestCard(round: RoundState, seat: Seat, legalCards: Card[], worlds: number, rng: Rng): Card {
  if (legalCards.length === 1) return legalCards[0];
  return tryCards(round, seat, legalCards, worlds, rng).reduce((a, b) => (b.sum > a.sum ? b : a)).card;
}

/**
 * How many points a card gives away against the best one, judged from what the player could see. Null when
 * there was no choice, or the card was not a legal one.
 */
export function pointsLost(round: RoundState, seat: Seat, legalCards: Card[], cardId: string, rng: Rng = Math.random): number | null {
  if (legalCards.length < 2 || !legalCards.some((c) => c.id === cardId)) return null;
  const worlds = 60;
  const tried = tryCards(round, seat, legalCards, worlds, rng);
  const best = Math.max(...tried.map((o) => o.sum));
  return Math.min(12, (best - tried.find((o) => o.card.id === cardId)!.sum) / worlds);
}

/**
 * The card that does better on average than the one that was played, and by how many points. Judged from what the
 * player could see: `round` must not show cards that were hidden from them. Null when there was no choice.
 */
export function betterCard(round: RoundState, seat: Seat, legalCards: Card[], cardId: string, worlds: number, rng: Rng): { card: Card; by: number } | null {
  if (legalCards.length < 2 || !legalCards.some((c) => c.id === cardId)) return null;
  const tried = tryCards(round, seat, legalCards, worlds, rng);
  const best = tried.reduce((a, b) => (b.sum > a.sum ? b : a));
  return { card: best.card, by: (best.sum - tried.find((o) => o.card.id === cardId)!.sum) / worlds };
}

/** What buying brings the buyer's team on average, in points, seen from `seat` holding five cards. */
export function contractValue(
  round: RoundState, seat: Seat, buyer: Seat, mode: GameMode, trumpSuit: Suit | null, worlds: number, rng: Rng,
  floorTo: Seat = buyer
): number {
  const n = numbering(mode, trumpSuit);
  const hand = round.hands[seat];
  const hands = [0, 0, 0, 0];
  const room = [8, 8, 8, 8];
  hands[seat] = setOf(hand, n);
  room[seat] -= hand.length;
  const floor = round.floorCard;
  let known = hands[seat];
  if (floor) {
    const bit = 1 << n.numberOf(floor);
    hands[floorTo] |= bit;
    known |= bit;
    room[floorTo]--;
  }
  const unseen: number[] = [];
  for (let card = 0; card < 32; card++) if (!((known >>> card) & 1)) unseen.push(card);

  const contract: Contract = {
    mode, trumpSuit, closed: false, buyer, double: 1, projectAbnat: [0, 0], projectPoints: [0, 0],
  };
  const mine = floor && floorTo === seat ? [...hand, floor] : hand;
  for (const p of detectProjects(mine, mode, seat)) {
    contract.projectAbnat[seat % 2] += projectComparisonAbnat(p, mode);
    contract.projectPoints[seat % 2] += projectGamePoints(p, mode);
  }
  const first = (round.dealerSeat + 1) % 4;
  let sum = 0;
  for (let w = 0; w < worlds; w++) {
    const world = deal(unseen, hands, room, [ALL, ALL, ALL, ALL], rng)!;
    sum += playOut(world, contract, n, first, [0, 0], [0, 0], []);
  }
  return ((buyer % 2 === 0 ? 1 : -1) * sum) / worlds;
}
