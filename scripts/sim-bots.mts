// Lets the levels of the computer players meet in full matches: npm run sim:bots [matches] [seed] [pair, like 5-4]
import {
  acceptPendingSawa, challengePendingSawa, chooseBotAction, claimSawa, createMatchState, declareProjects, finishKasho, getAllowedBidActions,
  openQayd, performDeckCut, placeBid, playCard, proceedAfterRound, startMatch, submitQaydClaim, submitWrongEkkaQayd,
  type BotMind, type MatchState, type Seat,
} from '../packages/engine/src/index.js';
import { buildBotView } from '../server/src/rooms/views.js';

const matches = Number(process.argv[2] ?? 200);
const seed = Number(process.argv[3] ?? 1);
const pairs = process.argv[4] ? [process.argv[4]] : ['2-1', '3-2', '4-3', '5-4', '5-1', '3-0', '5-0'];
const SEATS: Seat[] = [0, 1, 2, 3];

const seeded = (s: number) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const time: Record<string, { n: number; ms: number; max: number }> = {};
const seen = { rounds: 0, made: 0, sawa: 0, wrongSawa: 0 };

function step(state: MatchState, minds: (BotMind | undefined)[], rng: () => number): void {
  if (state.phase === 'round_over') return void proceedAfterRound(state, rng);
  if (state.phase === 'kasho') return void finishKasho(state, rng);
  const round = state.round!;
  if (state.phase === 'sawa_pending') {
    const caller = round.pendingSawa!.seat;
    const by = SEATS.find((s) => (s + caller) % 2 && chooseBotAction(buildBotView(state, s), s, minds[s], rng).kind === 'qayd_sawa');
    if (by === undefined) acceptPendingSawa(state);
    else {
      seen.wrongSawa++;
      challengePendingSawa(state, by);
    }
    return;
  }
  if (state.phase === 'qayd_verdict') return void proceedAfterRound(state, rng);
  const seat = state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
  const view = buildBotView(state, seat);
  const start = performance.now();
  const d = chooseBotAction(view, seat, minds[seat], rng);
  const ms = performance.now() - start;
  const t = (time[minds[seat]?.level ?? 0] ??= { n: 0, ms: 0, max: 0 });
  t.n++;
  t.ms += ms;
  t.max = Math.max(t.max, ms);
  if (d.kind === 'cut') performDeckCut(state, seat, d.cutIndex);
  else if (d.kind === 'bid') {
    const res = placeBid(state, seat, d.action, d.suit, rng);
    if (!res.ok) throw new Error(`${d.action}: ${res.error} (allowed ${getAllowedBidActions(state, seat).actions})`);
  } else if (d.kind === 'declare_projects') declareProjects(state, seat);
  else if (d.kind === 'sawa') {
    seen.sawa++;
    claimSawa(state, seat);
  } else if (d.kind === 'qayd') {
    openQayd(state, seat);
    submitQaydClaim(state, seat, d.claim);
  } else if (d.kind === 'qayd_ekka') submitWrongEkkaQayd(state, seat);
  else if (d.kind === 'play') {
    const res = playCard(state, seat, d.cardId, { declareEkka: d.declareEkka });
    if (!res.ok || round.violations.some((v) => v.type !== 'WRONG_EKKA')) throw new Error(`bad play: ${res.error}`);
  } else throw new Error(`stuck in ${state.phase}`);
}

const rows = pairs.map((pair) => {
  const [a, b] = pair.split('-').map(Number);
  const mind = (level: number): BotMind | undefined => (level ? { level: level as BotMind['level'], style: 'balanced' } : undefined);
  let wins = 0;
  let points = 0;
  let deals = 0;
  for (let i = 0; i < matches; i++) {
    const rng = seeded(seed * 100_003 + (i >> 1)); // each pair of matches starts with the same cards, sides swapped
    const isUs = i % 2 === 0;
    const minds = SEATS.map((s) => mind((s % 2 === 0) === isUs ? a : b));
    const player = (seat: Seat) => ({ seat, id: `b${seat}`, name: '', isBot: true, connected: true });
    const state = createMatchState(`${seed}-${i}`, { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, { ruleMode: 'qayd', enableDeckCut: false });
    startMatch(state, rng);
    for (let guard = 0; state.phase !== 'match_over'; guard++) {
      if (guard > 20_000) throw new Error('endless match');
      step(state, minds, rng);
    }
    if ((state.winnerTeam === 'us') === isUs) wins++;
    points += (isUs ? 1 : -1) * (state.scoreUs - state.scoreThem);
    deals += state.history.length;
    seen.rounds += state.history.length;
    seen.made += state.history.filter((h) => h.buyerSucceeded).length;
  }
  const p = wins / matches;
  return {
    pair: `${a || 'stand-in'} against ${b || 'stand-in'}`,
    wins: `${(100 * p).toFixed(1)}% ± ${(196 * Math.sqrt((p * (1 - p)) / matches)).toFixed(1)}`,
    'points a round': (points / deals).toFixed(2),
  };
});
console.table(rows);
console.table(Object.entries(time).map(([level, t]) => ({ level, 'ms a move': (t.ms / t.n).toFixed(3), slowest: t.max.toFixed(1) })));
console.log(`buyer made it ${((100 * seen.made) / seen.rounds).toFixed(0)}%, Sawa ${seen.sawa}, wrong ones caught ${seen.wrongSawa}`);
