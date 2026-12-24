import {
  createMatchState,
  startMatch,
  type Contest,
  type LeagueRules,
  type OnlineFailure,
  type Seat,
  type SeatPlayer,
  type Team,
  type PlaySettings,
} from '@kammelhom/engine';
import { config } from '../config.js';
import type { Leagues } from '../leagues/leagues.js';
import type { JoinRequest } from '../net/parse.js';
import { computerOf, isComputer } from '../ranked/computers.js';
import { resultFor, type MatchEnd } from '../ranked/matches.js';
import { rankedRoomId } from '../ranked/queue.js';
import type { Ranked } from '../ranked/ranked.js';
import type { Accounts } from '../store/accounts.js';
import type { JoinResult } from './cluster.js';
import { CONTEST, dropped, goneTooLong, isOutage, isPlaying, isRanked, owesResult, seatsToFree } from './contestRules.js';
import { talliesOf } from './judge.js';
import { ensureDistinctBotVoices, humansBySeat, seatCharacter, SEATS, seatOfUser } from './seats.js';
import type { SharedTables } from './sharedTables.js';
import { createTable } from './table.js';
import type { RoomTurns } from './turns.js';
import type { RoomContext } from './types.js';

export interface LeagueTable {
  leagueId: string;
  name: string;
  rules: LeagueRules;
}

/** What this needs from the rooms of the server. */
export interface ContestHost {
  readonly play: PlaySettings;
  readonly rooms: ReadonlyMap<string, RoomContext>;
  readonly turns: RoomTurns;
  addRoom(ctx: RoomContext): void;
  adopt(ctx: RoomContext): void;
  vacate(ctx: RoomContext, seat: Seat, forGood: boolean): void;
  endWithoutWinner(ctx: RoomContext): void;
  countStart(ctx: RoomContext): void;
  tellUser(userId: string, event: string, data: unknown): void;
}

const WATCH_EVERY_MS = 1000;
const RESULT_RETRY_MS = 5000;
/** A running ranked match shows this often that it is alive. Without a sign for `DEAD_MS` it is void. */
const ALIVE_EVERY_MS = 2 * 60_000;
const DEAD_MS = 15 * 60_000;

const NOT_ALLOWED: JoinResult = { ok: false, code: 'NOT_ALLOWED', error: 'هذه الجلسة ليست لك' };

/** Tables whose match counts: opens ranked ones, watches who is absent, and saves every result once. */
export class Contests {
  /** Tables whose result is being saved, or waits for its next try. */
  private recording = new Set<RoomContext>();
  private timers: NodeJS.Timeout[];

  constructor(
    private host: ContestHost,
    private tables: SharedTables,
    private ranked: Ranked,
    private accounts: Accounts,
    private leagues: Leagues
  ) {
    const every = (ms: number, run: () => void) => setInterval(run, ms).unref();
    this.timers = [
      every(WATCH_EVERY_MS, () => this.watch()),
      every(ALIVE_EVERY_MS, () => this.showLife()),
      every(config.tableLeaseMs * 5, () => void this.findLostMatches()),
    ];
  }

  close(): void {
    for (const timer of this.timers) clearInterval(timer);
  }

  /** Tables that count for something choose who may enter. Returns the league of a table to open, or a refusal. */
  async admit(userId: string, req: JoinRequest): Promise<LeagueTable | JoinResult | null> {
    const ctx = this.host.rooms.get(req.roomId);
    if (!ctx) {
      if (!req.leagueId) return null;
      const found = await this.leagues.forTable(req.leagueId, userId);
      return found ? { ...found, leagueId: req.leagueId } : NOT_ALLOWED;
    }
    const isSeated = seatOfUser(ctx, userId) !== undefined;
    if (isRanked(ctx)) return isSeated && !req.spectate ? null : NOT_ALLOWED;
    if (ctx.contest?.kind !== 'league' || isSeated) return null;
    return (await this.leagues.forTable(ctx.contest.leagueId, userId)) ? null : NOT_ALLOWED;
  }

  async openRankedTable(matchId: string): Promise<boolean> {
    const roomId = rankedRoomId(matchId);
    if (this.host.rooms.has(roomId)) return true;
    if (this.host.rooms.size >= config.maxTables) return false;
    const match = await this.ranked.matches.get(matchId);
    if (!match) return false;
    const accounts = await Promise.all(match.players.map((p) => (isComputer(p.userId) ? null : this.accounts.get(p.userId))));
    if (!(await this.tables.reserve(roomId))) {
      // Another server made it. If that one is gone already, the table is continued here
      const found = await this.tables.take(roomId);
      if (found === 'missing' || 'busy' in found) return false;
      if (!this.host.rooms.has(roomId)) this.host.adopt(found);
      return true;
    }
    const player = (seat: Seat): SeatPlayer => {
      const { userId: id } = match.players[seat];
      const computer = computerOf(id);
      if (computer) return seatCharacter(seat, computer);
      return {
        seat,
        id,
        name: accounts[seat]?.displayName ?? 'لاعب',
        avatarUrl: accounts[seat]?.avatarUrl,
        voiceActor: accounts[seat]?.preferences.voiceActor,
        isBot: false,
        connected: false,
      };
    };
    const state = createMatchState(roomId, { 0: player(0), 1: player(1), 2: player(2), 3: player(3) }, {
      ruleMode: config.rankedRules,
      turnTimeoutSec: this.host.play.turnSec,
      targetScore: 152,
      enableDeckCut: false,
    });
    const contest: Contest = { kind: 'ranked', matchId };
    const ctx = createTable({ state, hostName: '', isPrivate: true, password: null, contest });
    ctx.starters = humansBySeat(ctx);
    for (const { userId, mu } of match.players) if (!isComputer(userId)) ctx.strength[userId] = mu;
    ensureDistinctBotVoices(ctx);
    ctx.emptySince = Date.now();
    startMatch(state, ctx.shuffle.rng);
    this.host.countStart(ctx);
    for (const s of SEATS) dropped(ctx, s);
    ctx.decision.humanEndsAt = Date.now() + CONTEST.firstTurnMs;
    this.host.addRoom(ctx);
    this.host.turns.resume(ctx);
    await this.tables.open(ctx);
    return true;
  }

  /** Null if all players at the table may start a match of their league now. */
  async refuseLeagueStart(ctx: RoomContext): Promise<OnlineFailure | null> {
    if (ctx.contest?.kind !== 'league') return null;
    const { leagueId } = ctx.contest;
    const members = await Promise.all(Object.values(humansBySeat(ctx)).map((id) => this.leagues.forTable(leagueId, id)));
    return members.every(Boolean) ? null : { ok: false, code: 'NOT_ALLOWED' };
  }

  /** Every second: who stayed away too long, and which results still have to be saved. */
  private watch(): void {
    for (const ctx of [...this.host.rooms.values()]) {
      this.recordIfOver(ctx);
      if (ctx.state.phase === 'waiting') for (const seat of seatsToFree(ctx)) this.host.vacate(ctx, seat, true);
      if (!(isRanked(ctx) || ctx.quick) || !isPlaying(ctx)) continue;
      if (isOutage(ctx)) {
        if (isRanked(ctx)) this.host.endWithoutWinner(ctx);
      } else for (const seat of goneTooLong(ctx)) if (isPlaying(ctx)) this.host.vacate(ctx, seat, true);
    }
  }

  /** Saves the result, and tries again until it worked. Saving twice changes nothing. */
  recordIfOver(ctx: RoomContext): void {
    if (!owesResult(ctx) || this.recording.has(ctx)) return;
    this.recording.add(ctx);
    this.save(ctx)
      .then(() => {
        ctx.contestRecorded = true;
        this.recording.delete(ctx);
        if (this.host.rooms.get(ctx.state.roomId) === ctx) this.tables.changed(ctx);
      })
      .catch((err: Error) => {
        console.error('[contest] result not saved, trying again:', err.message);
        setTimeout(() => this.recording.delete(ctx), RESULT_RETRY_MS).unref();
      });
  }

  private async save(ctx: RoomContext): Promise<void> {
    const { contest, state, starters, shuffle } = ctx;
    const { winnerTeam: winner, scoreUs, scoreThem } = state;
    if (contest?.kind === 'ranked') {
      const left = [...ctx.leftSeats.values()];
      await this.finishRanked(contest.matchId, { winner, left, score: [scoreUs, scoreThem], seed: shuffle.seed, tallies: talliesOf(ctx) });
    } else if (contest?.kind === 'league') {
      // It counts for the four who started, so nobody escapes a loss by leaving
      if (!winner || !SEATS.every((s) => starters[s])) return;
      const kaboots = (team: Team) => state.history.filter((r) => r.outcome === 'kaboot' && r.ardTeam === team).length;
      await this.leagues.record(
        contest.leagueId,
        shuffle.commitment, // new for every match, also for a rematch at the same table
        starters as Record<Seat, string>,
        winner,
        { us: scoreUs, them: scoreThem },
        { us: kaboots('us'), them: kaboots('them') }
      );
    }
  }

  private async finishRanked(matchId: string, end: MatchEnd): Promise<void> {
    const match = await this.ranked.matches.finish(matchId, end);
    for (const { userId } of match?.players ?? []) {
      if (isComputer(userId)) continue;
      const result = resultFor(match!, userId);
      if (result) this.host.tellUser(userId, 'ranked:result', result);
    }
  }

  private showLife(): void {
    for (const { contest } of this.host.rooms.values()) {
      if (contest?.kind !== 'ranked') continue;
      this.ranked.matches.keepAlive(contest.matchId).catch((err: Error) => console.error('[ranked]', err.message));
    }
  }

  /** Continues ranked tables whose server is gone, even if none of their players comes back. */
  private async findLostMatches(): Promise<void> {
    try {
      for (const { matchId, aliveAt } of await this.ranked.matches.unfinished()) {
        const roomId = rankedRoomId(matchId);
        if (this.host.rooms.has(roomId)) continue;
        const found = await this.tables.take(roomId);
        if (found === 'missing') {
          const isDead = Date.now() - aliveAt > DEAD_MS;
          if (isDead) await this.finishRanked(matchId, { winner: null, left: [], score: [0, 0], seed: '' });
        } else if (!('busy' in found) && !this.host.rooms.has(roomId)) this.host.adopt(found);
      }
    } catch (err) {
      console.error('[ranked] could not look for lost matches:', (err as Error).message);
    }
  }
}
