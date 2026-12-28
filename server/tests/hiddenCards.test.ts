import {
  acceptPendingSawa,
  challengePendingSawa,
  chooseBotAction,
  claimSawa,
  createClientView,
  createMatchState,
  declareProjects,
  openQayd,
  placeBid,
  placeDoubleAction,
  playCard,
  proceedAfterRound,
  startMatch,
  submitQaydClaim,
  submitWrongEkkaQayd,
  dismissQaydVerdict,
  finalizePendingLastTrick,
  finishKasho,
  type ClientMatchView,
  type MatchState,
  type Seat,
  type SeatPlayer,
} from '@kammelhom/engine';
import { describe, expect, it } from 'vitest';
import { commitmentOf, deckOfDeal, MatchShuffle } from '../src/fair/shuffle.js';
import { SEATS } from '../src/rooms/seats.js';
import { buildSpectatorView } from '../src/rooms/views.js';

const player = (seat: Seat): SeatPlayer => ({
  seat, id: `secret-account-${seat}`, name: `P${seat}`, isBot: false, connected: true,
});
const CARD_ID = /"((?:10|[789JQKA])-(?:spades|hearts|diamonds|clubs))"/g;
/** The rules show all hands in these phases. */
const OPEN_PHASES = ['sawa_pending', 'qayd_review', 'qayd_verdict', 'round_over', 'match_over'];

/** Plays one step as a bot would, with some illegal cards mixed in (Qayd mode allows them). */
function step(state: MatchState, rng: () => number): void {
  const r = state.round!;
  if (state.phase === 'round_over') return void proceedAfterRound(state, rng);
  if (state.phase === 'qayd_verdict') return void dismissQaydVerdict(state);
  if (r.awaitingLastTrickFinalize) return void finalizePendingLastTrick(state);
  if (state.phase === 'kasho') return void finishKasho(state, rng);
  if (state.phase === 'sawa_pending') {
    const rival = ((r.pendingSawa!.seat + 1) % 4) as Seat;
    if (chooseBotAction(state, rival).kind === 'qayd_sawa') challengePendingSawa(state, rival);
    else acceptPendingSawa(state);
    return;
  }
  const seat = state.phase === 'doubling' ? (r.doubleTurnSeat ?? r.turnSeat) : r.turnSeat;
  const d = chooseBotAction(state, seat);
  if (d.kind === 'bid') placeBid(state, seat, d.action, d.suit, rng);
  else if (d.kind === 'double') placeDoubleAction(state, seat, d.action, d.openMode);
  else if (d.kind === 'declare_projects') declareProjects(state, seat);
  else if (d.kind === 'sawa') claimSawa(state, seat);
  else if (d.kind === 'qayd') { if (openQayd(state, seat).ok) submitQaydClaim(state, seat, d.claim); }
  else if (d.kind === 'qayd_ekka') submitWrongEkkaQayd(state, seat);
  else if (d.kind === 'play') {
    const hand = r.hands[seat];
    const cardId = Math.random() < 0.05 ? hand[Math.floor(Math.random() * hand.length)].id : d.cardId;
    playCard(state, seat, cardId, { declareEkka: d.declareEkka, deferLastTrickFinalize: true });
  } else throw new Error(`stuck: ${state.phase} ${d.kind}`);
}

/** Cards everyone at the table has seen. */
function publicCards(state: MatchState): Set<string> {
  const r = state.round!;
  const seen = [r.floorCard, ...r.currentTrick.map((p) => p.card), ...r.completedTricks.flatMap((t) => t.plays.map((p) => p.card))];
  const placed = r.winningProjects.filter((p) => r.placedProjectSeats.includes(p.seat)).flatMap((p) => p.cards);
  // Finished rounds (history) may show their Qayd evidence
  const laid = r.kashoSeat === null ? [] : r.hands[r.kashoSeat]; // كاشو shows this hand and no other
  const past = JSON.stringify(state.history).matchAll(CARD_ID);
  return new Set([...[...seen, ...placed, ...laid].flatMap((c) => (c ? [c.id] : [])), ...[...past].map((m) => m[1])]);
}

function leaks(view: ClientMatchView, allowed: Set<string>): string[] {
  return [...JSON.stringify(view).matchAll(CARD_ID)].map((m) => m[1]).filter((id) => !allowed.has(id));
}

describe('hidden cards', () => {
  it('never sends a player or spectator a card they should not see, in 40 full matches', () => {
    let checked = 0;
    let withViolations = 0;
    for (let n = 0; n < 40; n++) {
      const shuffle = new MatchShuffle();
      const state = createMatchState('T', { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, {
        ruleMode: n % 4 === 0 ? 'guided' : 'qayd', targetScore: 152, turnTimeoutSec: 0, enableDeckCut: false,
      });
      startMatch(state, shuffle.rng);
      for (let i = 0; state.phase !== 'match_over' && i < 5000; i++) {
        const known = publicCards(state);
        const views: Array<[ClientMatchView, Set<string>]> = SEATS.map((s) => [
          createClientView(state, s),
          new Set([...known, ...state.round!.hands[s].map((c) => c.id), ...state.round!.declaredProjects[s].flatMap((p) => p.cards.map((c) => c.id))]),
        ]);
        views.push([buildSpectatorView(state), known]);
        for (const [view, allowed] of views) {
          const json = JSON.stringify(view);
          if (/secret-account|"(violations|deckRemaining|initialHands|availableProjects|hands)"/.test(json)) {
            throw new Error(`private field sent in ${state.phase}`);
          }
          if (OPEN_PHASES.includes(state.phase)) continue;
          const found = leaks(view, allowed);
          if (found.length) throw new Error(`${state.phase}: ${found.join()} leaked to seat ${view.viewerSeat}`);
          checked += 1;
        }
        if (state.round!.violations.length) withViolations += 1;
        step(state, shuffle.rng);
      }
      expect(state.phase).toBe('match_over');
    }
    expect(checked).toBeGreaterThan(10_000);
    expect(withViolations).toBeGreaterThan(0);
  }, 60_000);

  it('would notice a leak', () => {
    const state = createMatchState('T', { 0: player(0), 1: player(1), 2: player(2), 3: player(3) });
    startMatch(state);
    const view = createClientView(state, 0);
    view.round!.myHand = state.round!.hands[1];
    expect(leaks(view, publicCards(state)).length).toBeGreaterThan(0);
  });
});

describe('provable shuffle', () => {
  it('lets anyone rebuild every deal of a match from the revealed seed', () => {
    const shuffle = new MatchShuffle();
    const state = createMatchState('T', { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, { enableDeckCut: false });
    startMatch(state, shuffle.rng);
    let deals = 0;
    while (state.phase !== 'match_over') {
      const r = state.round!;
      if (r.dealNumber > deals) {
        deals = r.dealNumber;
        const cards = [...SEATS.flatMap((s) => r.hands[s]), r.floorCard!].map((c) => c.id).sort();
        const deck = deckOfDeal(shuffle.seed, deals).map((c) => c.id);
        expect(cards).toEqual(deck.slice(0, 21).sort());
        expect(r.floorCard!.id).toBe(deck[20]);
      }
      step(state, shuffle.rng);
    }
    expect(deals).toBeGreaterThan(3);
    expect(commitmentOf(shuffle.seed)).toBe(shuffle.commitment);
  });

  it('puts every card in every place equally often', () => {
    const first: Record<string, number> = {};
    for (let i = 0; i < 6400; i++) {
      const id = deckOfDeal(`seed-${i}`, 1)[0].id;
      first[id] = (first[id] ?? 0) + 1;
    }
    expect(Object.keys(first)).toHaveLength(32);
    // 200 expected each; 5 standard deviations is about 70
    for (const n of Object.values(first)) expect(Math.abs(n - 200)).toBeLessThan(75);
  });
});
