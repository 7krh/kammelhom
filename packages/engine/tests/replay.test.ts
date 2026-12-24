import { expect, it } from 'vitest';
import {
  acceptPendingSawa, chooseBotAction, claimSawa, createMatchState, declareProjects, packCards, performDeckCut, placeBid, playCard,
  proceedAfterRound, replayOf, startMatch, submitWrongEkkaQayd, unpackCards, type MatchState, type ReplayRound, type Seat,
} from '../src/index.js';

/** Plays a match between computers and calls `look` after every step. */
function play(look: (state: MatchState) => void): MatchState {
  const player = (seat: Seat) => ({ seat, id: `b${seat}`, name: '', isBot: true, connected: true });
  const state = createMatchState('m', { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, { ruleMode: 'qayd' });
  startMatch(state);
  for (let i = 0; state.phase !== 'match_over' && i < 5000; i++) {
    look(state);
    if (state.phase === 'sawa_pending') { acceptPendingSawa(state); continue; }
    if (state.phase === 'round_over' || state.phase === 'qayd_verdict') { proceedAfterRound(state); continue; }
    const round = state.round!;
    const seat = state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
    const d = chooseBotAction(state, seat, { level: 3, style: 'balanced' });
    if (d.kind === 'bid') placeBid(state, seat, d.action, d.suit);
    else if (d.kind === 'cut') performDeckCut(state, seat, d.cutIndex);
    else if (d.kind === 'declare_projects') declareProjects(state, seat);
    else if (d.kind === 'play') playCard(state, seat, d.cardId, d.declareEkka);
    else if (d.kind === 'claim_sawa') claimSawa(state, seat);
    else submitWrongEkkaQayd(state, seat);
  }
  return state;
}

it('writes cards in two letters and back', () => {
  const cards = unpackCards('AsThKd7cJs');
  expect(cards.map((c) => c.id)).toEqual(['A-spades', '10-hearts', 'K-diamonds', '7-clubs', 'J-spades']);
  expect(packCards(cards)).toBe('AsThKd7cJs');
});

it('keeps every card of every round, small', () => {
  const rounds: ReplayRound[] = [];
  let mid = 0;
  const state = play((s) => {
    const r = replayOf(s);
    if (s.phase === 'cutting') expect(r).toBeNull();
    if (r && !r.end && r.tricks.some((t) => t.won === undefined)) mid++;
    if (r?.end && rounds.at(-1)?.n !== r.n) rounds.push(structuredClone(r));
  });
  expect(mid).toBeGreaterThan(0);
  expect(rounds.length).toBeGreaterThanOrEqual(state.history.length - 1);
  for (const [i, r] of rounds.entries()) {
    expect(r.n).toBe(i + 1);
    const dealt = r.hands.map((h) => unpackCards(h).map((c) => c.id));
    expect(new Set(dealt.flat()).size).toBe(32);
    r.tricks.forEach((t, k) => {
      unpackCards(t.cards).forEach((c, j) => expect(dealt[(t.lead + j) % 4]).toContain(c.id));
      if (k > 0) expect(t.lead).toBe(r.tricks[k - 1].won);
    });
    expect(r.end!.total).toEqual([state.history[i].totalUsAfter, state.history[i].totalThemAfter]);
    expect(JSON.stringify(r).length).toBeLessThan(1500);
  }
});
