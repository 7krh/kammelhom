import {
  acceptPendingSawa,
  challengePendingSawa,
  chooseBotAction,
  claimSawa,
  createMatchState,
  declareProjects,
  finishKasho,
  mindOf,
  openQayd,
  performDeckCut,
  placeBid,
  placeDoubleAction,
  playCard,
  proceedAfterRound,
  startMatch,
  submitQaydClaim,
  submitWrongEkkaQayd,
  type MatchState,
  type Season,
  type Seat,
  type SeatPlayer,
  type Team,
} from '@kammelhom/engine';
import { config } from '../config.js';
import { MatchShuffle } from '../fair/shuffle.js';
import { seatCharacter } from '../rooms/seats.js';
import { buildBotView } from '../rooms/views.js';
import type { Db, Item } from '../store/db.js';
import { computerOf, COMPUTER_IDS, fillTable, isComputer } from './computers.js';
import type { Matches } from './matches.js';
import { skillOfLevel } from './rating.js';

/** The computer players also meet each other, in real matches that nobody watches, so their places keep moving. */
export const COMPUTER_MATCHES = {
  everyMs: 8 * 60_000,
  /** At the start of a season, until all of them have played a few. */
  firstEveryMs: 10_000,
  firstGames: 5,
};
const LOOK_EVERY_MS = 5000;
/** The clock all servers share, so only one of them plays each match. */
const CLOCK = { pk: 'COMPUTERS', sk: 'CLOCK' };
const SEATS: Seat[] = [0, 1, 2, 3];

function step(state: MatchState, rng: () => number): void {
  const choose = (seat: Seat) => chooseBotAction(buildBotView(state, seat), seat, mindOf(state.players[seat]), rng);
  if (state.phase === 'round_over' || state.phase === 'qayd_verdict') return void proceedAfterRound(state, rng);
  if (state.phase === 'kasho') return void finishKasho(state, rng);
  const round = state.round!;
  if (state.phase === 'sawa_pending') {
    const caller = round.pendingSawa!.seat;
    const by = SEATS.find((s) => (s + caller) % 2 === 1 && choose(s).kind === 'qayd_sawa');
    if (by === undefined) acceptPendingSawa(state);
    else challengePendingSawa(state, by);
    return;
  }
  const seat = state.phase === 'doubling' ? (round.doubleTurnSeat ?? round.turnSeat) : round.turnSeat;
  const d = choose(seat);
  if (d.kind === 'cut') performDeckCut(state, seat, d.cutIndex);
  else if (d.kind === 'bid') placeBid(state, seat, d.action, d.suit, rng);
  else if (d.kind === 'double') placeDoubleAction(state, seat, d.action, d.openMode);
  else if (d.kind === 'declare_projects') declareProjects(state, seat);
  else if (d.kind === 'sawa') claimSawa(state, seat);
  else if (d.kind === 'qayd') {
    if (openQayd(state, seat).ok) submitQaydClaim(state, seat, d.claim);
  } else if (d.kind === 'qayd_ekka') submitWrongEkkaQayd(state, seat);
  else if (d.kind === 'play') playCard(state, seat, d.cardId, { declareEkka: d.declareEkka });
}

/** Plays one match between four computer players, a little at a time so the tables of people do not wait. */
export async function playComputers(ids: string[]): Promise<{ winner: Team; score: [number, number] } | null> {
  const player = (seat: Seat): SeatPlayer => seatCharacter(seat, computerOf(ids[seat])!);
  const state = createMatchState('COMPUTERS', { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, {
    ruleMode: config.rankedRules,
    targetScore: 152,
    enableDeckCut: false,
  });
  const { rng } = new MatchShuffle();
  startMatch(state, rng);
  for (let moves = 0; state.phase !== 'match_over'; moves++) {
    if (moves > 20_000) return null;
    step(state, rng);
    await new Promise((ok) => (moves % 8 === 0 ? setTimeout(ok, 4) : setImmediate(ok)));
  }
  return state.winnerTeam && { winner: state.winnerTeam, score: [state.scoreUs, state.scoreThem] };
}

export class ComputerMatches {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private nextAt = 0;

  constructor(private db: Db, private matches: Matches, private openSeason: () => Promise<Season | null>) {}

  start(): void {
    this.timer ??= setInterval(() => void this.look(), LOOK_EVERY_MS).unref();
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async look(): Promise<void> {
    if (this.busy || Date.now() < this.nextAt) return;
    this.busy = true;
    try {
      await this.playNext();
    } catch (err) {
      console.error('[ranked] match between computers:', (err as Error).message);
    } finally {
      this.busy = false;
    }
  }

  /** Plays the next match if it is time and no other server does. True when one was played. */
  async playNext(now = Date.now()): Promise<boolean> {
    const clock = await this.db.get<Item & { at: number }>(CLOCK);
    if (clock && clock.at > now) {
      this.nextAt = clock.at;
      return false;
    }
    const season = await this.openSeason();
    if (!season) return false;
    const lines = (await this.matches.board(season)).filter((r) => isComputer(r.userId)).sort((a, b) => a.games - b.games);
    const isFirst = lines[0].games < COMPUTER_MATCHES.firstGames;
    this.nextAt = now + (isFirst ? COMPUTER_MATCHES.firstEveryMs : COMPUTER_MATCHES.everyMs);
    if (!(await this.db.write({ put: { ...CLOCK, at: this.nextAt } as Item, expect: clock?.v ?? 'new' }))) return false;

    // Those who played least go first
    const { userId } = lines[Math.floor(Math.random() * Math.min(15, COMPUTER_IDS.length))];
    const first = { userId, ...skillOfLevel(computerOf(userId)!.level), since: now, partners: [] };
    const ids = fillTable(first, [], now, new Set([userId]), Math.random).map((p) => p.userId);
    const end = await playComputers(ids);
    if (end) await this.matches.recordComputers(ids, season.id, end);
    return end !== null;
  }
}
