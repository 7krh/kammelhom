import type { BotLevel, MatchSettings } from './types.js';

/** What the server and the game say to each other about accounts, ranked play and seasons. */

export type SignInMethod = 'discord' | 'google' | 'email' | 'password';

/** Fixed codes, so the game can explain them in either language. */
export type OnlineError =
  | 'SIGN_IN_REQUIRED' | 'INVALID_EMAIL' | 'EMAIL_TAKEN' | 'NO_USERNAME' | 'RANKED_CLOSED' | 'RANKED_BANNED' | 'IN_MATCH'
  | 'NOT_FOUND' | 'NOT_ALLOWED' | 'FULL' | 'ENDED' | 'INVALID' | 'LIMIT' | 'USED_BY_OTHER' | 'LAST_METHOD'
  | 'BANNED' | 'BAD_NAME' | 'WRONG_CODE' | 'WRONG_PASSWORD' | 'NAME_TAKEN' | 'NOT_CONFIGURED' | 'UNAVAILABLE';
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
  admin: boolean;
  /** On the real site, for developers: they may open the dev site. */
  canOpenDev?: boolean;
  /** Whoever runs the game may look at `GET /me/numbers`. */
  canSeeNumbers?: boolean;
}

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

/** POST /report: becomes a GitHub issue. Nothing in it may identify the player. */
export interface ProblemReport {
  kind: 'bug' | 'idea' | 'crash';
  text: string;
  /** Filled in by the game. */
  details: { version: string; screen: string; language: string; device: string; error?: string };
}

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
//                    queue:ended { reason: 'removed' | 'closed' }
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

// --- Admins only, under /api/admin ---

/** GET /admin/overview */
export interface AdminOverview { people: number; tables: number; reports: number; moreReports: boolean; days: DayNumbers[] }
export interface AdminPerson { id: string; name: string; avatarUrl?: string }
/** GET /admin/reports?after= { reports, next }   POST /admin/reports/close { id } */
export interface AdminReport { id: string; at: number; by: AdminPerson; about: AdminPerson; reason: PlayerReportReason; table: MatchKind; said: string[] }
/** GET /admin/players?name= { players }   GET /admin/players/:id { player, log } */
export interface AdminPlayer extends AdminPerson {
  guest: boolean; admin: boolean; methods: SignInMethod[]; stats: Me['stats']; createdAt: number; lastSeenAt: number; bannedUntil?: number; mutedUntil?: number;
}
/** `until`: 0 lifts it, FOREVER never ends. POST /admin/players/:id { player } */
export type AdminAction = { action: 'ban' | 'mute'; until: number } | { action: 'rename'; name: string };
/** GET /admin/log?after= { log, next } */
export interface AdminLogLine { at: number; by: string; about: AdminPerson; action: AdminAction['action']; until?: number; oldName?: string }
/** The year 2100 stands for "for good". */
export const FOREVER = Date.UTC(2100, 0, 1);

/** Admins only: POST /admin/seasons, PATCH /admin/seasons/:id. Without one, the next season starts by itself. */
export type NewSeason = Omit<Season, 'id'>;

