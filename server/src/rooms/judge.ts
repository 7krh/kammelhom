import { getCurrentTrickWinner, getLegalCards, partnerOf, pointsLost, type Seat } from '@kammelhom/engine';
import { noTally, type Tally } from '../ranked/points.js';
import { isRanked } from './contestRules.js';
import { SEATS } from './seats.js';
import type { RoomContext } from './types.js';
import { buildBotView } from './views.js';

/**
 * Looks at a card a person is about to play in ranked: how much worse is it than the best one, judged only by
 * what they could see? Returns what notes it down, for when the card was really played.
 */
export function judgeCard(ctx: RoomContext, seat: Seat, cardId: string): (() => void) | null {
  if (!isRanked(ctx) || ctx.state.phase !== 'playing' || ctx.state.round?.turnSeat !== seat) return null;
  const round = buildBotView(ctx.state, seat).round!;
  const { currentTrick, mode, trumpSuit } = round;
  if (!mode) return null;
  const { legalCards } = getLegalCards(round.hands[seat], seat, currentTrick, mode, trumpSuit, round.hokmOpenMode);
  const lost = pointsLost(round, seat, legalCards, cardId);
  if (lost === null) return null;
  const helps = currentTrick.length > 0 && getCurrentTrickWinner(currentTrick, mode, trumpSuit)?.seat === partnerOf(seat);
  return () => {
    const share = (ctx.judged[seat] ??= { play: [0, 0], help: [0, 0] })[helps ? 'help' : 'play'];
    share[0] += lost;
    share[1] += 1;
  };
}

/** How the people who are still there played the whole match. */
export function talliesOf({ state, starters, judged }: RoomContext): Partial<Record<Seat, Tally>> {
  const tallies: Partial<Record<Seat, Tally>> = {};
  for (const seat of SEATS) {
    if (state.players[seat].isBot || state.players[seat].id !== starters[seat]) continue;
    const tally: Tally = { ...noTally(), ...judged[seat] };
    for (const { buyerSeat, buyerSucceeded, qaydResult } of state.history) {
      if (qaydResult) {
        if (qaydResult.accuserSeat === seat) tally.qayd = [tally.qayd[0] + Number(qaydResult.valid), tally.qayd[1] + 1];
      } else if (buyerSeat === seat) tally.buy = [tally.buy[0] + Number(buyerSucceeded), tally.buy[1] + 1];
    }
    tallies[seat] = tally;
  }
  return tallies;
}
