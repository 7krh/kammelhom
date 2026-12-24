import type { Contest } from '@kammelhom/engine';
import { MatchShuffle } from '../fair/shuffle.js';
import { newFilm } from '../games/film.js';
import { TokenBucket } from '../net/rateLimit.js';
import { keepHost, SEATS } from './seats.js';
import type { RoomContext } from './types.js';

/** Raise it when a saved table changes shape: a server never guesses at a format it does not know. */
const FORMAT = 1;

type TableStart = Pick<
  RoomContext,
  'state' | 'hostName' | 'hostAvatarUrl' | 'isPrivate' | 'password' | 'discordInstanceId'
> & { contest?: Contest | null };

/** A table that nobody is connected to yet. */
export function createTable(start: TableStart): RoomContext {
  return {
    ...start,
    hostId: null,
    removed: [],
    quick: null,
    strength: {},
    contest: start.contest ?? null,
    contestRecorded: false,
    replay: [],
    film: newFilm(),
    starters: {},
    judged: {},
    away: {},
    shuffle: new MatchShuffle(),
    passwordTries: new TokenBucket(60, 1),
    createdAt: Date.now(),
    startedAt: Date.now(),
    progress: { step: '', at: Date.now() },
    statsRecorded: false,
    leftSeats: new Map(),
    emptySince: null,
    socketBySeat: {},
    seatBySocket: new Map(),
    spectators: new Map(),
    botTimer: null,
    turnTimer: null,
    trickRevealTimer: null,
    qaydTimer: null,
    sawaTimer: null,
    roundTimer: null,
    turnDeadlineAt: null,
    decision: {},
    afkUntilBySeat: {},
    autoPlaySeats: new Set(),
    autoRoundSeats: new Set(),
    sawaTappedSeats: new Set(),
    trickReveal: null,
    chat: [],
  };
}

const freeze = (ctx: RoomContext) => ({
  format: FORMAT,
  start: {
    state: ctx.state,
    hostName: ctx.hostName,
    hostAvatarUrl: ctx.hostAvatarUrl,
    isPrivate: ctx.isPrivate,
    password: ctx.password,
    discordInstanceId: ctx.discordInstanceId,
    contest: ctx.contest,
  } satisfies TableStart,
  progress: {
    hostId: ctx.hostId,
    removed: ctx.removed,
    quick: ctx.quick,
    strength: ctx.strength,
    createdAt: ctx.createdAt,
    startedAt: ctx.startedAt,
    progress: ctx.progress,
    statsRecorded: ctx.statsRecorded,
    contestRecorded: ctx.contestRecorded,
    replay: ctx.replay,
    film: ctx.film,
    starters: ctx.starters,
    judged: ctx.judged,
    away: ctx.away,
    decision: ctx.decision,
    afkUntilBySeat: ctx.afkUntilBySeat,
    trickReveal: ctx.trickReveal,
    chat: ctx.chat,
  },
  seed: ctx.shuffle.seed,
  drawn: ctx.shuffle.drawn,
  leftSeats: [...ctx.leftSeats],
  autoPlaySeats: [...ctx.autoPlaySeats],
});

/** Everything needed to continue a table elsewhere. Holds all four hands: never log it. */
export const saveTable = (ctx: RoomContext): string => JSON.stringify(freeze(ctx));

/** The table without its connections and timers, or null if another version saved it. */
export function loadTable(saved: string): RoomContext | null {
  const data = JSON.parse(saved) as ReturnType<typeof freeze>;
  if (data.format !== FORMAT) return null;
  const ctx: RoomContext = {
    ...createTable(data.start),
    ...data.progress,
    shuffle: new MatchShuffle(data.seed, data.drawn),
    leftSeats: new Map(data.leftSeats),
    autoPlaySeats: new Set(data.autoPlaySeats),
  };
  // Saved before tables had a host and open seats, when anyone could take the seat of a bot
  if (data.progress.hostId === undefined && ctx.state.phase === 'waiting') {
    for (const s of SEATS) if (ctx.state.players[s].isBot) ctx.state.players[s].open = true;
  }
  keepHost(ctx);
  return ctx;
}
