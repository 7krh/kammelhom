import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createDeck, shuffleDeck, type Card } from '@kammelhom/engine';

/** One Fisher-Yates shuffle of 32 cards uses 31 random numbers. */
export const DRAWS_PER_DEAL = 31;

/** Random number `index` of a match, in [0, 1). */
function draw(seed: string, index: number): number {
  const bytes = createHmac('sha256', seed).update(String(index)).digest();
  return bytes.readUIntBE(0, 6) / 2 ** 48;
}

export const commitmentOf = (seed: string): string => createHash('sha256').update(seed).digest('hex');

/**
 * Every shuffle of a match comes from one secret 256-bit seed. Players get its SHA-256 before the
 * first deal and the seed itself after the match, so anyone can check that no deal was changed.
 */
export class MatchShuffle {
  readonly commitment: string;

  constructor(
    readonly seed: string = randomBytes(32).toString('hex'),
    /** How many random numbers were used, to continue the match on another server. */
    public drawn = 0
  ) {
    this.commitment = commitmentOf(seed);
  }

  readonly rng = (): number => draw(this.seed, this.drawn++);
}

/** Rebuilds the shuffled deck of deal `dealNumber` (from 1) from a revealed seed. */
export function deckOfDeal(seed: string, dealNumber: number): Card[] {
  let index = (dealNumber - 1) * DRAWS_PER_DEAL;
  return shuffleDeck(createDeck(), () => draw(seed, index++));
}
