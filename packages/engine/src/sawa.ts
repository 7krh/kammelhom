import { HOKM_TRUMP_STRENGTH, SUITS, SUN_STRENGTH } from './deck.js';
import { RoundState, Seat } from './types.js';

/** Highest card of a set. */
const top = (cards: number): number => 31 - Math.clz32(cards);
/** All cards from 0 up to and including `card`. */
const upTo = (card: number): number => (2 << card) - 1;
const suitCards = (suit: number): number => 0xff << (suit * 8);

const COUNT = Array.from({ length: 256 }, (_, set) => set.toString(2).replace(/0/g, '').length);
/** The nth highest card of one suit, as a set of its own. */
const nthHighest = (set: number, n: number): number => {
  for (; n > 1; n--) set ^= 1 << top(set);
  return 1 << top(set);
};

/**
 * Whether the team of `seat`, who leads, wins every remaining trick whatever the others play (سوا).
 * The caller picks their own cards; the other three, partner included, may play anything legal.
 *
 * The answer is exact for 1 to 8 cards: every continuation is searched, but each position only once, and
 * most are settled at sight. To be quick a hand is one 32-bit set, 8 bits per suit from weakest to strongest
 * card, and seats count from the caller: 0 caller, 1 and 3 opponents, 2 partner.
 */
export function canClaimSawa(
  round: Pick<RoundState, 'hands' | 'mode' | 'trumpSuit' | 'hokmOpenMode' | 'trumpBroken'>,
  seat: Seat
): boolean {
  if (!round.mode || round.hands[seat].length === 0) return false;
  const trump = round.mode === 'hokm' && round.trumpSuit ? SUITS.indexOf(round.trumpSuit) : -1;
  const trumps = trump < 0 ? 0 : suitCards(trump);
  const closed = round.hokmOpenMode === 'closed';
  const hands = [0, 1, 2, 3].map((i) =>
    round.hands[((seat + i) % 4) as Seat].reduce((set, { suit, rank }) => {
      const strength = suit === round.trumpSuit && trump >= 0 ? HOKM_TRUMP_STRENGTH : SUN_STRENGTH;
      return set | (1 << (SUITS.indexOf(suit) * 8 + strength[rank]));
    }, 0)
  );
  const settled = new Map<string, boolean>();

  /** Same rules as `getLegalCards`. */
  const legal = (s: number, leadSuit: number, best: number, bestSeat: number, broken: boolean): number => {
    const hand = hands[s];
    if (leadSuit < 0) return (closed && !broken && hand & ~trumps) || hand;
    const follow = hand & suitCards(leadSuit);
    const higher = hand & suitCards(best >> 3) & ~upTo(best);
    if (follow) return (leadSuit === trump && higher) || follow;
    if ((bestSeat ^ s) % 2 === 0) return hand; // partner is winning
    return (best >> 3 === trump ? higher : hand & trumps) || hand;
  };

  /**
   * The caller is on lead: true when running every suit from the top wins, false when an opponent can
   * always keep a card that beats it, undefined when it has to be played out.
   */
  const atSight = (broken: boolean): boolean | undefined => {
    const canPullTrumps = !closed || broken || !(hands[0] & ~trumps);
    let runs = true;
    let beaten = false;
    let partnerDucks = !(hands[2] & trumps); // the partner is never made to take a trick
    let partnerTakesLast = false;
    for (let suit = 0; suit < 4; suit++) {
      const mine = (hands[0] >>> (suit * 8)) & 0xff;
      for (let s = 1; s < 4; s++) {
        const theirs = (hands[s] >>> (suit * 8)) & 0xff;
        if (!theirs) continue;
        if (suit === trump && (!canPullTrumps || COUNT[mine] < COUNT[theirs])) runs = false;
        if (!mine) continue;
        // Each lead of the suit takes one card from them, so only this many of mine can be beaten
        const contested = Math.min(COUNT[mine], COUNT[theirs]);
        if (nthHighest(mine, contested) < theirs) {
          if (s !== 2) beaten = true;
          else if (
            // Only the very last card of the hand may go to the partner
            suit === trump || partnerTakesLast || contested < COUNT[mine] ||
            (hands[0] & trumps && !canPullTrumps) ||
            (contested > 1 && nthHighest(mine, contested - 1) < theirs)
          ) runs = false;
          else partnerTakesLast = true;
        }
        if (s === 2) {
          for (let m = mine, t = theirs; m && t; m &= m - 1, t &= t - 1) {
            if ((t & -t) > (m & -m)) partnerDucks = false;
          }
        }
      }
    }
    if (beaten) return partnerDucks ? false : undefined;
    return runs || undefined;
  };

  /**
   * Who holds each card still out, from the highest of each suit down: equal maps play out the same.
   * In a plain suit it only matters where the opponents' cards lie between the team's, not which opponent's
   * is higher; and a plain suit the team has run out of is never led again.
   */
  const position = (lead: number, broken: boolean): string => {
    let key = lead + (broken ? 'b' : '');
    const team = hands[0] | hands[2];
    for (let suit = 0; suit < 4; suit++) {
      let owners = 1;
      let waiting = 0; // cards of opponent 3 held back until those of opponent 1 beside them are written
      const isPlain = suit !== trump;
      let left = (isPlain && !(team & suitCards(suit)) ? 0 : team | hands[1] | hands[3]) & suitCards(suit);
      while (left) {
        const card = 1 << top(left);
        left &= ~card;
        if (isPlain && hands[3] & card) waiting++;
        else {
          if (team & card) for (; waiting; waiting--) owners = owners * 4 + 3;
          owners = owners * 4 + (hands[0] & card ? 0 : hands[1] & card ? 1 : hands[2] & card ? 2 : 3);
        }
      }
      for (; waiting; waiting--) owners = owners * 4 + 3;
      key += ',' + owners;
    }
    return key;
  };

  const winsAll = (lead: number, broken: boolean): boolean => {
    if (!hands[0]) return true;
    const known = lead === 0 ? atSight(broken) : undefined;
    if (known !== undefined) return known;
    const key = position(lead, broken);
    let result = settled.get(key);
    if (result === undefined) {
      result = winsTrick(lead, 0, 0, 0, -1, -1, lead, broken);
      settled.set(key, result);
    }
    return result;
  };

  /** `table`: the cards of this trick; `ours`: those of the team; `best` and `bestSeat`: the one winning it. */
  const winsTrick = (
    lead: number, played: number, table: number, ours: number,
    leadSuit: number, best: number, bestSeat: number, broken: boolean
  ): boolean => {
    if (played === 4) return bestSeat % 2 === 0 && winsAll(bestSeat, broken);
    const s = (lead + played) % 4;
    const hand = hands[s];
    const options = legal(s, leadSuit, best, bestSeat, broken);

    // Neighbours with no card between them that matters (see `position`) are worth the same: keep the lowest
    const elsewhere = table | ((hands[0] | hands[1] | hands[2] | hands[3]) & ~hand);
    const team = ours | hands[0] | hands[2];
    let distinct = 0;
    let hasIdle = false;
    for (let left = options, below = -1; left; left &= left - 1) {
      const card = top(left & -left);
      const suit = card >> 3;
      const isOpponentPlain = s % 2 === 1 && suit !== trump;
      const between = upTo(card) & ~upTo(below);
      if (isOpponentPlain && !(team & suitCards(suit))) {
        if (!hasIdle) distinct |= 1 << card;
        hasIdle = true;
      } else if (below < 0 || below >> 3 !== suit || (isOpponentPlain ? team : elsewhere) & between) {
        distinct |= 1 << card;
      }
      below = card;
    }

    // Likely answers first: what beats the trick, then cards of suits the caller does not hold
    let beating = distinct;
    if (leadSuit >= 0) {
      beating &= suitCards(best >> 3) & ~upTo(best);
      if (best >> 3 !== trump) beating |= distinct & trumps;
    }
    let useless = 0;
    for (let suit = 0; suit < 4; suit++) if (!(hands[0] & suitCards(suit))) useless |= suitCards(suit);
    const groups =
      s === 0 ? [distinct & trumps, distinct & ~trumps]
      : s === 2 ? [distinct & ~beating & useless, distinct & ~beating & ~useless, beating]
      : [beating, distinct & ~beating & useless, distinct & ~beating & ~useless];

    for (const group of groups) {
      for (let left = group; left; ) {
        const card = s === 0 || group === beating ? top(left) : top(left & -left);
        left &= ~(1 << card);
        const beats = (beating >>> card) & 1;
        hands[s] = hand & ~(1 << card);
        const wins = winsTrick(
          lead, played + 1, table | (1 << card), s % 2 ? ours : ours | (1 << card), leadSuit < 0 ? card >> 3 : leadSuit,
          beats ? card : best, beats ? s : bestSeat, broken || card >> 3 === trump
        );
        hands[s] = hand;
        if (wins === (s === 0)) return wins;
      }
    }
    return s !== 0;
  };
  return winsAll(0, round.trumpBroken);
}
