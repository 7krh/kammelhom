import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CHARACTERS, chooseBotAction, createMatchState, faceOf, findExposedViolationForBot, getLegalCards, performDeckCut, pickCharacter,
  placeBid, playCard, declareProjects, claimSawa, acceptPendingSawa, finishKasho, proceedAfterRound, startMatch, submitWrongEkkaQayd,
  type BotLevel, type Card, type MatchState, type Seat,
} from '../src/index.js';

const LEVELS: BotLevel[] = [1, 2, 3, 4, 5];
const card = (id: string): Card => {
  const [rank, suit] = id.split('-');
  return { id, rank, suit } as Card;
};
const newMatch = (id: string): MatchState => {
  const player = (seat: Seat) => ({ seat, id: `b${seat}`, name: '', isBot: true, connected: true });
  return createMatchState(id, { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, { ruleMode: 'qayd', enableDeckCut: false });
};

/** Seat 1 did not follow spades, and showed one a trick later. */
function afterACheat(id: string): MatchState {
  const state = newMatch(id);
  startMatch(state);
  const round = state.round!;
  const plays = (cards: string[]) => cards.map((c, i) => ({ seat: i as Seat, card: card(c) }));
  Object.assign(round, {
    mode: 'sun', buyerSeat: 0, buyerTeam: 'us', biddingPhase: 'settled', turnSeat: 2, currentTrickIndex: 2, currentTrick: [],
    completedTricks: [
      { index: 0, leadSeat: 0, plays: plays(['A-spades', '7-hearts', '7-spades', '8-spades']), winnerSeat: 0, abnat: 11 },
      { index: 1, leadSeat: 0, plays: plays(['10-spades', '9-spades', 'J-spades', 'Q-spades']), winnerSeat: 0, abnat: 15 },
    ],
    violations: [{ id: 'v', trickIndex: 0, offenderSeat: 1, playedCard: card('7-hearts'), type: 'NO_FOLLOW_SUIT', requiredCards: [card('9-spades')], reasonAr: '' }],
  });
  state.phase = 'playing';
  return state;
}

describe('levels of the computer players', () => {
  it('catch a cheat more often the better they are, and do not change their mind', () => {
    const rates = LEVELS.map((level) => {
      let caught = 0;
      for (let i = 0; i < 300; i++) {
        const state = afterACheat(`m${i}`);
        const ask = () => chooseBotAction(state, 2, { level, style: 'balanced' }).kind === 'qayd';
        const first = ask();
        expect(ask()).toBe(first);
        if (first) caught++;
      }
      return caught / 300;
    });
    expect(rates[0]).toBe(0);
    expect(rates[4]).toBe(1);
    for (let i = 1; i < 5; i++) expect(rates[i]).toBeGreaterThan(rates[i - 1]);
    expect(findExposedViolationForBot(afterACheat('m'), 2)?.offenderSeat).toBe(1);
  });

  it('play whole matches by the rules at every level and style', () => {
    for (const level of LEVELS) {
      for (const style of ['calm', 'balanced', 'bold'] as const) {
        const state = newMatch(`${level}${style}`);
        startMatch(state);
        for (let i = 0; state.phase !== 'match_over'; i++) {
          expect(i).toBeLessThan(5000);
          if (state.phase === 'kasho') { finishKasho(state); continue; }
          if (state.phase === 'sawa_pending') { acceptPendingSawa(state); continue; }
          if (state.phase === 'round_over' || state.phase === 'qayd_verdict') { proceedAfterRound(state); continue; }
          const round = state.round!;
          const seat = state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
          const d = chooseBotAction(state, seat, { level, style });
          if (d.kind === 'bid') expect(placeBid(state, seat, d.action, d.suit)).toMatchObject({ ok: true });
          else if (d.kind === 'cut') performDeckCut(state, seat, d.cutIndex);
          else if (d.kind === 'declare_projects') declareProjects(state, seat);
          else if (d.kind === 'sawa') claimSawa(state, seat);
          else if (d.kind === 'qayd_ekka') submitWrongEkkaQayd(state, seat);
          else if (d.kind === 'play') {
            const { legalCards } = getLegalCards(round.hands[seat], seat, round.currentTrick, round.mode!, round.trumpSuit, round.hokmOpenMode);
            expect(legalCards.map((c) => c.id)).toContain(d.cardId);
            playCard(state, seat, d.cardId, { declareEkka: d.declareEkka });
          } else throw new Error(`${d.kind} in ${state.phase}`);
        }
      }
    }
  }, 30_000);
});

describe('characters', () => {
  it('have their own names and a drawing each', () => {
    expect(CHARACTERS).toHaveLength(150);
    for (const key of ['id', 'name', 'nameEn'] as const) expect(new Set(CHARACTERS.map((c) => c[key])).size).toBe(150);
    for (const c of CHARACTERS) expect(existsSync(new URL(`../../../client/public${faceOf(c)}`, import.meta.url))).toBe(true);
  });

  it('are picked near the level asked for, never twice at a table', () => {
    for (const level of LEVELS) expect(pickCharacter(level, []).level).toBe(level);
    const legends = CHARACTERS.filter((c) => c.level === 5).map((c) => c.name);
    expect(pickCharacter(5, legends).level).toBe(4);
  });
});
