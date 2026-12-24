import type { Contest, MatchState, ReplayRound, Seat, TrickPlay } from '@kammelhom/engine';
import type { MatchShuffle } from '../fair/shuffle.js';
import type { Film } from '../games/film.js';
import type { TokenBucket } from '../net/rateLimit.js';
import type { Tally } from '../ranked/points.js';
import type { Skill } from '../ranked/rating.js';
import type { Away } from './contestRules.js';

export interface ChatMessage {
  id: string;
  senderName: string;
  seat?: Seat;
  text: string;
  isSystem?: boolean;
  createdAt: number;
}

export interface SpectatorInfo {
  /** Random label for this visit, not the account id. */
  id: string;
  name: string;
  avatarUrl?: string;
}

export interface PublicRoomSummary {
  roomId: string;
  hostName: string;
  hostAvatarUrl?: string;
  /** People only, no bots. */
  playerCount: number;
  maxPlayers: 4;
  spectatorCount: number;
  phase: MatchState['phase'];
  ruleMode: 'qayd' | 'guided';
  turnTimeoutSec: number;
  targetScore: number;
  isPrivate: boolean;
  hasPassword: boolean;
  /** Before the match: seats a player can take. */
  openSeats: number;
  discordInstanceId?: string;
  createdAt: number;
  contest?: Contest;
}

export interface RoomMetaPayload {
  turnDeadlineAt: number | null;
  turnTotalSec: number;
  afkUntilBySeat: Partial<Record<Seat, number>>;
  autoPlaySeats: Seat[];
  trickReveal: {
    plays: TrickPlay[];
    winnerSeat: Seat;
    trickIndex: number;
    sweeping: boolean;
    isLastTrick: boolean;
    tapDeadlineAt: number;
    tappedSeats: Seat[];
  } | null;
  chat: ChatMessage[];
  spectators: SpectatorInfo[];
  spectatorCount: number;
  isPrivate: boolean;
  hasPassword: boolean;
  isSpectator?: boolean;
  /** Proof of a fair deal: the seed's SHA-256 from the start, the seed once the match is over. */
  fairness: { commitment: string; seed: string | null };
  contest?: Contest;
  /** Who may change and start a friendly table. Null at ranked and quick play tables. */
  hostSeat: Seat | null;
  /** A quick play table: it starts by itself. */
  quick: boolean;
}

export interface RoomContext {
  state: MatchState;
  shuffle: MatchShuffle;
  /** The account of the host. */
  hostId: string | null;
  hostName: string;
  hostAvatarUrl?: string;
  /** Accounts the host took out. They may not come back. */
  removed: string[];
  /**
   * Set at quick play tables. `left`: seats whose player left before the match. `skills`: of all four, by seat.
   * `late`: accounts that joined after the first round.
   */
  quick: { openedAt: number; left: Seat[]; closing: boolean; skills?: Skill[]; late?: string[] } | null;
  /** The hidden skill (`mu`) of the people who sat here, by account, where it is known. */
  strength: Record<string, number>;
  isPrivate: boolean;
  password: string | null;
  passwordTries: TokenBucket;
  discordInstanceId?: string;
  createdAt: number;
  /** When the match began, or the table before its first one. */
  startedAt: number;
  /** The last thing that moved the match on: `step` changes with it. */
  progress: { step: string; at: number };
  statsRecorded: boolean;
  /** What the match counts for. Null at friendly tables. */
  contest: Contest | null;
  contestRecorded: boolean;
  /** The rounds that ended, card by card. */
  replay: ReplayRound[];
  /** The match as it was seen, step by step. */
  film: Film;
  /** Who played when the match started. Set for contests only. */
  starters: Partial<Record<Seat, string>>;
  /** Ranked only: how the cards of each person were. */
  judged: Partial<Record<Seat, Pick<Tally, 'play' | 'help'>>>;
  /** Used in ranked matches, and before friendly ones. */
  away: Partial<Record<Seat, Away>>;
  /** Seats people left during this match: they may only come back to the same hand. */
  leftSeats: Map<string, Seat>;
  /** Since when nobody is connected, or null. */
  emptySince: number | null;
  socketBySeat: Partial<Record<Seat, string>>;
  seatBySocket: Map<string, Seat>;
  spectators: Map<string, SpectatorInfo>;
  botTimer: NodeJS.Timeout | null;
  turnTimer: NodeJS.Timeout | null;
  trickRevealTimer: NodeJS.Timeout | null;
  qaydTimer: NodeJS.Timeout | null;
  sawaTimer: NodeJS.Timeout | null;
  roundTimer: NodeJS.Timeout | null;
  turnDeadlineAt: number | null;
  /** When the current decision runs out. Kept until a move is made, so nobody can restart the clock. */
  decision: { humanEndsAt?: number; botMovesAt?: number };
  afkUntilBySeat: Partial<Record<Seat, number>>;
  autoPlaySeats: Set<Seat>;
  /** Auto-play that ends with the round. Test tools only. */
  autoRoundSeats: Set<Seat>;
  sawaTappedSeats: Set<Seat>;
  trickReveal: RoomMetaPayload['trickReveal'];
  chat: ChatMessage[];
}
