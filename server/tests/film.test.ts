import { expect, it } from 'vitest';
import {
  acceptPendingSawa, chooseBotAction, claimSawa, createMatchState, declareProjects, finishKasho, performDeckCut, placeBid, playCard, proceedAfterRound,
  startMatch, statesOf, submitWrongEkkaQayd, type MatchState, type Seat,
} from '@kammelhom/engine';
import { finishedFilm, record, unpack } from '../src/games/film.js';
import { createTable, loadTable, saveTable } from '../src/rooms/table.js';

/** One move of whoever is asked. */
function move(state: MatchState): void {
  if (state.phase === 'kasho') return void finishKasho(state);
  if (state.phase === 'sawa_pending') return void acceptPendingSawa(state);
  if (state.phase === 'round_over' || state.phase === 'qayd_verdict') return void proceedAfterRound(state);
  const round = state.round!;
  const seat = state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
  const d = chooseBotAction(state, seat, { level: 3, style: 'balanced' });
  if (d.kind === 'bid') placeBid(state, seat, d.action, d.suit);
  else if (d.kind === 'cut') performDeckCut(state, seat, d.cutIndex);
  else if (d.kind === 'declare_projects') declareProjects(state, seat);
  else if (d.kind === 'play') playCard(state, seat, d.cardId, { declareEkka: d.declareEkka });
  else if (d.kind === 'sawa') claimSawa(state, seat);
  else if (d.kind === 'qayd_ekka') submitWrongEkkaQayd(state, seat);
  else throw new Error(d.kind);
}

it('records a match exactly, also over a change of server, without names or accounts', () => {
  const player = (seat: Seat) => ({ seat, id: `account-${seat}`, name: `Name${seat}`, avatarUrl: 'https://x/y.png', isBot: seat === 3, connected: true });
  const state = createMatchState('SECRET-ROOM', { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, { ruleMode: 'qayd' });
  let ctx = createTable({ state, hostName: 'Name0', isPrivate: true, password: 'pw' });
  startMatch(ctx.state);
  const seen: string[] = [];
  const what = ({ phase, round, scoreUs, scoreThem, history }: Pick<MatchState, 'phase' | 'round' | 'scoreUs' | 'scoreThem' | 'history'>) =>
    JSON.stringify([phase, round?.hands, round?.bids, round?.currentTrick, round?.completedTricks, round?.declaredProjects, scoreUs, scoreThem, history]);
  for (let i = 0; i < 5000; i++) {
    record(ctx, 'm1');
    if (seen.at(-1) !== what(ctx.state)) seen.push(what(ctx.state));
    if (ctx.state.phase === 'match_over') break;
    if (i % 25 === 24) ctx = loadTable(saveTable(ctx))!;
    move(ctx.state);
  }
  const film = finishedFilm(ctx.film)!;
  const deals = unpack(film.deals);
  const states = deals.flatMap((deal) => statesOf(deal)).map(({ state: s }) => what(s));
  expect(states.filter((s, i) => s !== states[i - 1])).toEqual(seen);
  expect(film.people).toEqual(['account-0', 'account-1', 'account-2']);
  expect(JSON.stringify(deals)).not.toMatch(/account-|Name[012]|SECRET/);
  expect(statesOf(deals[0])[0].state.players[0]).not.toHaveProperty('avatarUrl');
  expect(film.deals.join('').length).toBeLessThan(100_000);

  // The next match at the same table starts empty
  startMatch(ctx.state);
  record(ctx, 'm2');
  expect(ctx.film).toMatchObject({ of: 'm2', deals: [], steps: [[expect.any(Number), { s: expect.anything() }]] });
});
