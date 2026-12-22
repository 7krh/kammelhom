import type { MatchSettings } from './types.js';

/** What the server and the game say to each other about accounts, ranked play and seasons. */

export type SignInMethod = 'discord' | 'google' | 'email';

/** Fixed codes, so the game can explain them in either language. */
export type OnlineError =
  | 'SIGN_IN_REQUIRED' | 'COOLDOWN' | 'RANKED_CLOSED' | 'RANKED_BANNED' | 'NEEDS_CASUAL_MATCHES' | 'IN_MATCH'
  | 'NOT_FOUND' | 'NOT_ALLOWED' | 'FULL' | 'ENDED' | 'INVALID' | 'LIMIT' | 'USED_BY_OTHER' | 'LAST_METHOD'
  | 'WRONG_CODE' | 'NOT_CONFIGURED' | 'UNAVAILABLE';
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
}

/** `GET /config`: what the game asks before it knows who is playing. */
export interface SiteConfig {
  discordClientId: string | null;
  discordOnly: boolean;
  site: 'real' | 'dev';
  /** On dev: where to go back to. */
  realSite?: string;
}
// GET    /auth/discord/start | /auth/google/start    ?link=1 adds it to the signed-in account; comes back to /?signin=ok|linked|USED_BY_OTHER|failed
// POST   /auth/email/start   { email, lang }         { ok }
// POST   /auth/email/verify  { email, code, link? }  { ok }
// POST   /auth/unlink        { method }              { ok }
// POST   /auth/logout | /auth/logout-all             { ok }
// PATCH  /me { name }   GET /me/export   DELETE /me  { ok }

/** POST /report: becomes a GitHub issue. Nothing in it may identify the player. */
export interface ProblemReport {
  kind: 'bug' | 'idea' | 'crash';
  text: string;
  /** Filled in by the game and shown to the player before sending. */
  details: { version: string; screen: string; language: string; device: string; error?: string };
}

// --- Ranked ---

export type RankId = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'kammelhom';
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
  placementsLeft: number;
  rank: RankId | null;
  place: number | null;
}
export interface BoardRow { place: number; name: string; avatarUrl?: string; points: number; games: number; wins: number; rank: RankId | null; me: boolean }
// GET /ranked/board?season=&after=   { season, rows: BoardRow[], next? }
// GET /ranked/seasons                { seasons: Season[] }
/** GET /ranked/history?after=  { matches: PlayedMatch[], next? } */
export interface PlayedMatch { id: string; endedAt: number; outcome: 'win' | 'loss' | 'void' | 'left'; pointsBefore: number; pointsAfter: number; seasonId: number }

export interface QueueStatus { waitingSince: number; searching: number }
export interface QueueOffer { offerId: string; expiresAt: number; accepted: number }
export interface RankedResult { matchId: string; outcome: PlayedMatch['outcome']; pointsBefore: number; pointsAfter: number; rankBefore: RankId | null; rankAfter: RankId | null; placementsLeft: number }

// Client to server:  queue:join {}   queue:leave {}   queue:answer { offerId, accept }   player:report { seat, reason }
export type PlayerReportReason = 'cheating' | 'bot' | 'left' | 'abuse';
// Server to client:  queue:status QueueStatus | null   queue:offer QueueOffer | null
//                    queue:ended { reason: 'declined' | 'other_declined' | 'closed'; backInQueue: boolean }
//                    ranked:start { matchId, roomId, seat: Seat }   ranked:result RankedResult   session:ended {}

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

/** Admins only: POST /admin/seasons, PATCH /admin/seasons/:id. Without one, the next season starts by itself. */
export type NewSeason = Omit<Season, 'id'>;

