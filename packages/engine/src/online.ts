import type { FilmDeal } from './film.js';
import type { ReplayRound } from './replay.js';
import type { BotLevel, MatchSettings, Seat, Team } from './types.js';

/** What the server and the game say to each other about accounts, ranked play and seasons. */

export type SignInMethod = 'discord' | 'google' | 'email' | 'password';

/** Fixed codes, so the game can explain them in either language. */
export type OnlineError =
  | 'SIGN_IN_REQUIRED' | 'INVALID_EMAIL' | 'EMAIL_TAKEN' | 'NO_USERNAME' | 'RANKED_CLOSED' | 'RANKED_BANNED' | 'IN_MATCH'
  | 'NOT_FOUND' | 'NOT_ALLOWED' | 'FULL' | 'ENDED' | 'INVALID' | 'LIMIT' | 'USED_BY_OTHER' | 'LAST_METHOD'
  | 'BANNED' | 'PAUSED' | 'FRESH_SIGN_IN' | 'ALREADY_DONE' | 'BAD_NAME' | 'WRONG_CODE' | 'WRONG_PASSWORD' | 'NAME_TAKEN' | 'NOT_CONFIGURED' | 'UNAVAILABLE';
/** Every answer below is `T & { ok: true }` or this. */
export interface OnlineFailure { ok: false; code: OnlineError; retryAt?: number }

// --- Account (HTTP, under /api) ---

/** GET /me */
export interface Me {
  id: string;
  name: string;
  avatarUrl?: string;
  guest: boolean;
  methods: { method: SignInMethod; label: string }[];
  /** Sign-in methods this server has set up. */
  available: SignInMethod[];
  stats: { played: number; wins: number; losses: number };
  /** From the people who run the game, until the player closes it with POST /me/told { id }. `staff:told` says there is a new one. */
  told?: StaffMessage;
  /** Answers from the team they have not opened. `staff:told` also says there is a new one. */
  unreadTickets?: number;
  /** For whoever helps to run the game: where the admin page is. */
  adminUrl?: string;
  /** On the real site: they may open the dev site. */
  canOpenDev?: boolean;
}

/** `kind`: what it is about. A penalty comes with its end. */
export interface StaffMessage { id: string; kind: 'tell' | 'warn' | 'ban' | 'mute' | 'rankedBan' | 'points' | 'resetRank'; text: string; until?: number }

export type MatchKind = 'quick' | 'ranked' | 'league' | 'friends' | 'bots';

/** One day of the whole game, in Riyadh time. */
export interface DayNumbers {
  day: string;
  /** Accounts and guests who opened the game. */
  visitors: number;
  /** Those of them who were never here before. */
  newPlayers: number;
  /** Those who started a match. */
  players: number;
  started: Partial<Record<MatchKind, number>>;
  finished: number;
  /** Matches that began in each hour of the day in Riyadh, by "0" to "23". */
  hours: Record<string, number>;
  /** How long people waited for a table: seconds together, and how many people. */
  waits: Partial<Record<'ranked' | 'quick', [seconds: number, people: number]>>;
  /** How many of `newPlayers` came again on another day within a week. */
  returned: number;
}

/** `GET /config`: what the game asks before it knows who is playing. */
export interface SiteConfig {
  discordClientId: string | null;
  discordOnly: boolean;
  site: 'real' | 'dev';
  /** On dev: where to go back to. */
  realSite?: string;
  /** Where the code can be read, once it is public. */
  sourceUrl?: string;
}
// GET    /auth/discord/start | /auth/google/start    ?link=1 adds it to the signed-in account; comes back to /?signin=ok|linked|USED_BY_OTHER|failed
// POST   /auth/email/start   { email, lang }         { ok }
// POST   /auth/email/verify  { email, code, link? }  { ok }
// A username and password, for players without Discord, Google or email. The recovery code is shown once.
// POST   /auth/password/register { username, password, link? }         { ok, recoveryCode }
// POST   /auth/password/login    { username, password }                { ok }
// POST   /auth/password/reset    { username, recoveryCode, password }  { ok, recoveryCode }  ends all other sessions
// POST   /auth/password/change   { password, newPassword }             { ok }                ends all other sessions
// POST   /auth/unlink        { method }              { ok }
// POST   /auth/logout | /auth/logout-all             { ok }
// PATCH  /me { name }   GET /me/export   DELETE /me  { ok }

// --- Support: private, between one player and the team ---

export type TicketKind = 'bug' | 'idea' | 'account';
export interface TicketLine { at: number; /** From the team. */ staff?: true; text: string }
export interface Ticket {
  id: string;
  kind: TicketKind;
  /** The team still has to look at it. */
  waiting: boolean;
  /** There is an answer the player has not opened. */
  unread?: true;
  lines: TicketLine[];
}
/** POST /support  { ticket } */
export interface NewTicket { kind: TicketKind; text: string; details: ProblemReport['details'] }
// GET  /support                          { tickets }  the newest first
// POST /support/:id/reply { text, seen } { ticket }   `seen`: how many lines they saw. ALREADY_DONE if there are more by now
// POST /support/:id/read                 { ok }
/** How many of a player's tickets may wait for the team at once. */
export const OPEN_TICKETS = 3;
/** After this many lines the player starts a new one. */
export const TICKET_LINES = 30;
export const TICKET_REPLY_LETTERS = 1000;

/** Becomes a public GitHub issue. Nothing in it may identify a player. Players send only `crash`, with POST /report. */
export interface ProblemReport {
  kind: 'bug' | 'idea' | 'crash';
  text: string;
  /** Filled in by the game. */
  details: { version: string; screen: string; language: string; device: string; error?: string };
}

// --- Finished games ---

/** One of the player's own games with people. `score` and `winner` go by seats: `us` are 0 and 2. */
export interface MyGame {
  id: string;
  kind: MatchKind;
  seat: Seat;
  people: { seat: Seat; name: string; avatarUrl?: string; left?: boolean }[];
  score: [us: number, them: number];
  winner: Team | null;
  endedAt: number;
}
/** GET /me/games?after= */
export interface MyGames { games: MyGame[]; next?: string }
/** A finished game to watch. Both are null for games from before they were kept. `cast`: `p0` of the film, then `p1`. */
export interface SavedReplay { replay: ReplayRound[] | null; film: FilmDeal[] | null; cast: { name: string; avatarUrl?: string }[] }
/** GET /me/games/:id */
export interface MyGameDetail extends MyGame, SavedReplay {}

// --- Ranked ---

export type RankId = 'bronze' | 'silver' | 'gold' | 'platinum' | 'emerald' | 'diamond' | 'elite' | 'kammelhom';
/** Every rank has three steps of 100 points, except the last, which has places instead. */
export const RANK_LINES: { rank: RankId; from: number }[] = (
  ['bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'elite', 'kammelhom'] as const
).map((rank, i) => ({ rank, from: i * 300 }));
export const rankAt = (points: number): RankId =>
  RANK_LINES[Math.min(RANK_LINES.length - 1, Math.max(0, Math.floor(points / 300)))].rank;
/** 3, then 2, then 1. Null in the last rank. */
export const stepAt = (points: number): number | null =>
  rankAt(points) === 'kammelhom' ? null : 3 - Math.floor((Math.max(0, points) % 300) / 100);
export interface Season { id: number; name: string; startsAt: number; endsAt: number; test: boolean }

/** GET /ranked */
export interface RankedOverview {
  season: Season | null;
  /** When it opens next, if ranked hours are set and it is closed now. */
  opensAt: number | null;
  lines: { rank: RankId; from: number }[];
  me: RankedMe | null;
  cannotPlay: OnlineFailure | null;
}
export interface RankedMe {
  points: number;
  games: number;
  wins: number;
  /** Null until the first matches of a season are done. */
  rank: RankId | null;
  placementsLeft: number;
  place: number | null;
  skills: RankedSkills;
}
/** In percent. Null while there is too little to judge. */
export interface RankedSkills { play: number | null; help: number | null; buy: number | null; qayd: number | null; best: number | null }
export interface BoardRow { place: number; name: string; avatarUrl?: string; points: number; games: number; wins: number; rank: RankId; me: boolean; level?: BotLevel }
// GET /ranked/board?season=&after=   { season, rows: BoardRow[], next? }
// GET /ranked/seasons                { seasons: Season[] }
/** GET /ranked/history?after=  { matches: PlayedMatch[], next? } */
export interface PlayedMatch { id: string; endedAt: number; outcome: 'win' | 'loss' | 'void' | 'left'; pointsBefore: number; pointsAfter: number; seasonId: number; quality?: number; placement?: boolean }

/** After this long in the ranked queue computer players take the empty seats. */
export const RANKED_FILL_MS = 15_000;
export interface QueueStatus { waitingSince: number; searching: number }
export interface RankedResult { matchId: string; outcome: PlayedMatch['outcome']; pointsBefore: number; pointsAfter: number; rankBefore: RankId | null; rankAfter: RankId | null; placementsLeft: number; parts?: PointPart[]; quality?: number; partnerLeft?: boolean }
/** What moved the points. The parts add up to the change. */
export interface PointPart {
  kind: 'result' | 'rivals' | 'score' | 'quality' | 'streak' | 'level' | 'start' | 'guard' | 'left';
  points: number;
}

// Client to server:  queue:join {}   queue:leave {}   player:report { seat, reason }
export type PlayerReportReason = 'cheating' | 'bot' | 'left' | 'abuse';
// Server to client:  queue:status QueueStatus | null
//                    queue:ended { reason: 'removed' | 'closed' | 'paused' }   'paused' also ends a search in quick play
//                    ranked:start { matchId, roomId, seat: Seat }   ranked:result RankedResult   session:ended {}

// --- Quick play: no rating, and computers only where no player was found. They are always marked ---

/** At the latest after this long computers take the empty seats, and at the earliest after a third of it. */
export const QUICK_FILL_MS = 15_000;
/** If there is still no table after this long, the game says that nobody is around and offers bots or a table. */
export const QUICK_NOBODY_MS = 45_000;
/** `searching` counts everyone in quick play, this player too. */
export interface QuickStatus {
  waitingSince: number;
  searching: number;
  /** How long after `waitingSince` the last empty seat gets a computer. */
  fillMs: number;
}
// Client to server:  quick:join {} -> { ok } | OnlineFailure   quick:leave {} -> { ok }
// Server to client:  quick:status QuickStatus | null   quick:start { roomId, seat: Seat }   (seated already, and the match starts by itself)

// --- The room before a friendly match ---
// `room:join` opens a table with three open seats, or with `soloBots` a match against bots that starts at once.
// The host is in RoomMeta as `hostSeat`. Only the host may start, change the settings or the seats:
// room:set_seat { seat, to: 'open' | 'bot' } -> { ok } | { ok: false, error }   on a player: takes them out, and they are told
// game:start is refused while a seat is open. A private table is not in the list and is joined by its code or /?table=CODE.

// --- Seasons players make themselves, for their friends ---

export interface LeagueRules { ruleMode: MatchSettings['ruleMode']; turnTimeoutSec: MatchSettings['turnTimeoutSec']; targetScore: number }
export interface League {
  id: string;
  code: string;
  name: string;
  ownerName: string;
  mine: boolean;
  startsAt: number;
  endsAt: number;
  rules: LeagueRules;
  points: { win: number; loss: number; kabootBonus: number };
  members: number;
  maxMembers: number;
  status: 'upcoming' | 'active' | 'ended';
}
export interface LeagueRow { place: number; memberId: string; name: string; avatarUrl?: string; points: number; played: number; wins: number; kaboots: number; me: boolean }
export interface LeagueMatch { endedAt: number; winners: [string, string]; losers: [string, string]; score: [number, number] }
// GET /leagues { leagues: League[] }     POST /leagues NewLeague { league }     POST /leagues/join { code } { league }
// GET /leagues/:id { league, rows: LeagueRow[], matches: LeagueMatch[] }
// PATCH /leagues/:id { name?, endsAt? }  DELETE /leagues/:id   POST /leagues/:id/leave   DELETE /leagues/:id/members/:memberId
export interface NewLeague { name: string; startsAt: number; endsAt: number; rules: LeagueRules; points: League['points']; maxMembers: number }
// A table of a league: `room:join` with `leagueId`. Only members may sit, and it counts when all four are members.

/** What a table counts for, in PublicRoomSummary and RoomMeta. Friendly tables have none. */
export type Contest = { kind: 'ranked'; matchId: string } | { kind: 'league'; leagueId: string; name: string };

/** Without one, the next season starts by itself. */
export type NewSeason = Omit<Season, 'id'>;

