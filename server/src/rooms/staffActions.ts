import { teamOf, type LiveGame, type MatchKind, type OnlineError, type Seat, type ToolUse, type WatchedGame } from '@kammelhom/engine';
import { recordId } from '../games/finished.js';
import { userOf } from '../auth/sessions.js';
import { isPlaying, isRanked } from './contestRules.js';
import type { RoomManager } from './RoomManager.js';
import { countHumanPlayers, SEATS, seatOfUser } from './seats.js';
import type { RoomContext } from './types.js';
import { buildMeta, buildSpectatorView } from './views.js';

/** What the admin page asks every server. Each one answers for the tables it runs. */
export type StaffQuestion =
  | { what: 'games' }
  | { what: 'health' }
  | { what: 'end'; roomId: string; by: string }
  | { what: 'say'; roomId: string; text: string }
  | { what: 'online' }
  | { what: 'kick'; userId: string; by: string }
  /** Whether both play in a match that counts for something. */
  | { what: 'together'; userId: string; by: string }
  /** `follower`: the server that wants to hear of every change for a while. */
  | { what: 'watch'; roomId: string; follower?: string }
  /** Staff wrote something for this player. */
  | { what: 'told'; userId: string }
  | { what: 'tool'; userId: string; use: ToolUse };
export type GamesAnswer = LiveGame[];
export type OnlineAnswer = { here: string[]; playing: { id: string; kind: MatchKind; room: string }[] };
export type KickAnswer = { kicked: boolean; ownMatch?: true; record?: string };
/** `none`: this server does not run the table. */
export type WatchAnswer = 'none' | WatchedGame;
export type SayAnswer = { said: boolean };
/** The kind of table that was ended. `ownMatch`: it counts for whoever asked, so somebody else must end it. */
export type EndAnswer = { ended: MatchKind | null; ownMatch?: true };
/** `none`: the tester plays at no table of this server. */
export type ToolAnswer = 'done' | 'none' | Extract<OnlineError, 'NOT_ALLOWED' | 'INVALID'>;

/** Nobody uses staff rights in a match that counts for themselves, also after leaving it. */
const playsIn = (ctx: RoomContext, userId: string): boolean => seatOfUser(ctx, userId) !== undefined || ctx.leftSeats.has(userId);
const isOwnMatch = (ctx: RoomContext, userId: string): boolean => (ctx.contest !== null || ctx.quick !== null) && playsIn(ctx, userId);

/** Turns take at most 30 seconds and a Qayd review 35. */
const STUCK_MS = 90_000;
const ENDED = 'الإدارة أنهت الجلسة';

export function kindOf(ctx: RoomContext): MatchKind {
  if (ctx.contest) return ctx.contest.kind;
  if (ctx.quick) return 'quick';
  return ctx.state.phase === 'waiting' || countHumanPlayers(ctx) > 1 ? 'friends' : 'bots';
}

/** Call whenever something is sent to the table. Chat, emotes and people coming and going do not count. */
export function noteProgress({ state, progress }: RoomContext): void {
  const { phase, history, round: r } = state;
  const step = JSON.stringify([
    phase, history.length, r?.dealNumber, r?.biddingPhase, r?.bids.length, r?.turnSeat, r?.doubleTurnSeat, r?.doubleLevel,
    r?.completedTricks.length, r?.currentTrick.length,
  ]);
  if (step !== progress.step) Object.assign(progress, { step, at: Date.now() });
}

/** Without a clock a person may think for as long as they like, and friends go on after a round when they want to. */
function waitsForPerson(rooms: RoomManager, ctx: RoomContext): boolean {
  const { phase, round, settings } = ctx.state;
  if (!isRanked(ctx) && (phase === 'round_over' || phase === 'qayd_verdict')) return true;
  if (settings.turnTimeoutSec !== 0 || phase === 'kasho' || phase === 'sawa_pending' || phase === 'qayd_review' || ctx.trickReveal) return false;
  const seat = phase === 'doubling' ? (round?.doubleTurnSeat ?? round?.turnSeat) : round?.turnSeat;
  return seat !== undefined && rooms.turns.getConnectedHumanSeats(ctx).includes(seat as Seat);
}

function liveGame(rooms: RoomManager, ctx: RoomContext): LiveGame {
  const { state, progress, seatBySocket } = ctx;
  const players = SEATS.map((s) => state.players[s]);
  const isLate = Date.now() - progress.at > STUCK_MS;
  return {
    id: state.roomId,
    record: state.phase === 'waiting' ? undefined : recordId(ctx),
    kind: kindOf(ctx),
    private: ctx.isPrivate,
    phase: state.phase === 'waiting' ? 'waiting' : isPlaying(ctx) ? 'playing' : 'finished',
    people: players.filter((p) => !p.isBot).map(({ id, name, avatarUrl }) => ({ id, name, avatarUrl })),
    computers: players.filter((p) => p.isBot && !p.open).length,
    score: [state.scoreUs, state.scoreThem],
    startedAt: ctx.startedAt,
    lastMoveAt: progress.at,
    stuck: isPlaying(ctx) && seatBySocket.size > 0 && isLate && !waitsForPerson(rooms, ctx),
  };
}

function end(rooms: RoomManager, roomId: string, by: string): EndAnswer {
  const ctx = rooms.rooms.get(roomId);
  if (!ctx || ctx.state.phase === 'match_over') return { ended: null };
  if (isOwnMatch(ctx, by)) return { ended: null, ownMatch: true };
  const ended = kindOf(ctx);
  if (ctx.state.phase === 'waiting') {
    if (ctx.quick) ctx.quick.closing = true;
    rooms.dismiss(ctx, ENDED);
    return { ended };
  }
  try {
    rooms.pushSystemChat(ctx, ENDED);
    rooms.endWithoutWinner(ctx);
  } catch (err) {
    rooms.closeBroken(ctx, err); // a table can be stuck because it is broken
  }
  return { ended };
}

function online(rooms: RoomManager): OnlineAnswer {
  const playing = [...rooms.rooms.values()].flatMap((ctx) =>
    SEATS.map((s) => ctx.state.players[s])
      .filter((p) => !p.isBot)
      .map(({ id }) => ({ id, kind: kindOf(ctx), room: ctx.state.roomId }))
  );
  return { here: [...new Set(rooms.localPlayers().map((s) => userOf(s).id))], playing };
}

/** Never a hidden card. */
export const watched = (rooms: RoomManager, ctx: RoomContext): WatchedGame => ({
  match: buildSpectatorView(ctx.state),
  meta: buildMeta(ctx, true),
  game: liveGame(rooms, ctx),
});

function watch(rooms: RoomManager, roomId: string, follower?: string): WatchAnswer {
  if (follower) rooms.watching.follow(roomId, follower);
  const ctx = rooms.rooms.get(roomId);
  return ctx ? watched(rooms, ctx) : 'none';
}

function kick(rooms: RoomManager, userId: string, by: string): KickAnswer {
  const ctx = [...rooms.rooms.values()].find((r) => r.state.phase !== 'match_over' && seatOfUser(r, userId) !== undefined);
  if (!ctx) return { kicked: false };
  if (isOwnMatch(ctx, by)) return { kicked: false, ownMatch: true };
  const record = ctx.state.phase === 'waiting' ? undefined : recordId(ctx);
  ctx.removed.push(userId);
  rooms.putOut(ctx, seatOfUser(ctx, userId)!, 'الإدارة طلعتك من الجلسة');
  return { kicked: true, record };
}

function say(rooms: RoomManager, roomId: string, text: string): SayAnswer {
  const ctx = rooms.rooms.get(roomId);
  if (!ctx) return { said: false };
  rooms.pushSystemChat(ctx, `الإدارة: ${text}`);
  rooms.broadcastMeta(ctx);
  return { said: true };
}

function useTool(rooms: RoomManager, userId: string, use: ToolUse): ToolAnswer {
  const ctx = [...rooms.rooms.values()].find((r) => isPlaying(r) && seatOfUser(r, userId) !== undefined);
  if (!ctx) return 'none';
  if (ctx.contest || ctx.quick) return 'NOT_ALLOWED';
  const { state } = ctx;
  const seat = seatOfUser(ctx, userId)!;
  const { targetScore } = state.settings;
  const isUs = teamOf(seat) === 'us';
  const setScore = (ours: number, theirs: number) => {
    [state.scoreUs, state.scoreThem] = isUs ? [ours, theirs] : [theirs, ours];
  };
  if (use.tool === 'autoRound') {
    ctx.autoPlaySeats.add(seat);
    ctx.autoRoundSeats.add(seat);
    rooms.broadcastAll(ctx);
    rooms.turns.resume(ctx);
  } else if (use.tool === 'score') {
    if (Math.max(use.ours, use.theirs) >= targetScore) return 'INVALID';
    setScore(use.ours, use.theirs);
    rooms.broadcastAll(ctx);
  } else {
    // As if the round had just ended with the last points
    const loser = Math.min(use.won === isUs ? state.scoreThem : state.scoreUs, targetScore - 1);
    if (use.won) setScore(targetScore, loser);
    else setScore(loser, targetScore);
    state.phase = 'round_over';
    rooms.turns.nextRound(ctx);
  }
  return 'done';
}

export function answerStaff(rooms: RoomManager, question: StaffQuestion): unknown {
  switch (question.what) {
    case 'games':
      return [...rooms.rooms.values()].map((ctx) => liveGame(rooms, ctx)) satisfies GamesAnswer;
    case 'health':
      return rooms.health();
    case 'end':
      return end(rooms, question.roomId, question.by);
    case 'say':
      return say(rooms, question.roomId, question.text);
    case 'online':
      return online(rooms);
    case 'kick':
      return kick(rooms, question.userId, question.by);
    case 'together':
      return [...rooms.rooms.values()].some((r) => isPlaying(r) && isOwnMatch(r, question.by) && seatOfUser(r, question.userId) !== undefined);
    case 'watch':
      return watch(rooms, question.roomId, question.follower);
    case 'told':
      rooms.tellUser(question.userId, 'staff:told', {});
      return true;
    case 'tool':
      return useTool(rooms, question.userId, question.use);
  }
}
