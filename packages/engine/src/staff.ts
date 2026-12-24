import type { DayNumbers, MatchKind, Me, NewSeason, PlayedMatch, PlayerReportReason, Season, SignInMethod } from './online.js';

/** What the admin page and the server say to each other, under /api/admin. Only with a staff sign-in. */

export type StaffRole = 'owner' | 'admin' | 'moderator' | 'tester';
/** From the lowest to the highest. Staff act only on people below them. */
export const STAFF_RANKS: readonly StaffRole[] = ['tester', 'moderator', 'admin', 'owner'];

/**
 * `punish`: decide reports. `players`: find anybody and act on them. `log`: everybody's actions, not only one's own.
 * `tools`: test tools, which exist only on the dev site.
 */
export type StaffAction =
  | 'overview' | 'health' | 'reports' | 'players' | 'games' | 'endGames' | 'seasons' | 'site' | 'log' | 'team' | 'tools';

const ADMIN: readonly StaffAction[] = [
  'overview', 'health', 'reports', 'players', 'games', 'endGames', 'seasons', 'site', 'log', 'tools',
];
const ALLOWED: Record<StaffRole, readonly StaffAction[]> = {
  owner: [...ADMIN, 'team'],
  admin: ADMIN,
  moderator: ['overview', 'reports', 'games'],
  tester: ['overview', 'health', 'tools'],
};
export const staffCan = (role: StaffRole, action: StaffAction): boolean => ALLOWED[role].includes(action);

/** The year 2100 stands for "for good". */
export const FOREVER = Date.UTC(2100, 0, 1);
/** The longest a moderator may ban or mute. */
export const MODERATOR_LONGEST_MS = 7 * 86_400_000;
/** Roles, seasons and penalties longer than a moderator may give need a staff sign-in this recent, else FRESH_SIGN_IN. */
export const STAFF_FRESH_MS = 15 * 60_000;
/** How long the one who decided a report can take it back. */
export const UNDO_MS = 10 * 60_000;

export interface AdminPerson { id: string; name: string; avatarUrl?: string }

/** GET /admin/me: for everybody with an account, so the page can say what is missing. Guests get SIGN_IN_REQUIRED. */
export interface AdminMe extends AdminPerson {
  /** The role in force. Null without a role, or without a staff sign-in. */
  role: StaffRole | null;
  /** Has a role, but must first sign in for the admin page. */
  needsSignIn: boolean;
  /** Until when dangerous actions work without signing in again. */
  freshUntil: number;
  /** The Discord or Google account of this staff sign-in, such as `discord:123`. */
  login: string | null;
  site: 'real' | 'dev';
}
// Signing in: GET /auth/discord/start?staff=1 | /auth/google/start?staff=1, on dev GET /door/start?to=admin.
// It comes back to /admin, or to /admin?signin=failed

// --- Overview ---

/** GET /admin/overview?days=30. Days are oldest first, and days without anyone are zeros. */
export interface AdminOverview { people: number; tables: number; reports: number; moreReports: boolean; days: DayNumbers[] }

// --- Reports ---

export interface AdminReport {
  id: string;
  at: number;
  about: AdminPerson;
  /** Not shown to moderators. */
  by?: AdminPerson;
  reason: PlayerReportReason;
  table: MatchKind;
  /** The last chat lines of the reported player. */
  said: string[];
  decision?: ReportDecision;
}
export interface ReportDecision { by: string; at: number; action: 'nothing' | 'ban' | 'mute' | 'rename'; until?: number; canUndo: boolean }
export interface EarlierReport { at: number; reason: PlayerReportReason; action?: ReportDecision['action'] }
/** GET /admin/reports?after=&closed=1  { reports: AdminReport[], next? }  open ones oldest first, closed ones newest first */
/** GET /admin/reports/:id  { report: AdminReportDetail } */
export interface AdminReportDetail extends AdminReport {
  player: Pick<AdminPlayer, 'guest' | 'role' | 'stats' | 'createdAt' | 'bannedUntil' | 'mutedUntil'>;
  earlier: EarlierReport[];
  log: AdminLogLine[];
}
/** POST /admin/reports/:id/decide  { report }  ALREADY_DONE if somebody else was faster */
export type AdminDecision = { action: 'nothing' } | { action: 'ban' | 'mute'; until: number } | { action: 'rename'; name: string };
// POST /admin/reports/:id/undo  { report }

// --- Players ---

/** GET /admin/players?name=  { players }   GET /admin/players/:id  { player, log, reports: EarlierReport[] } */
export interface AdminPlayer extends AdminPerson {
  guest: boolean;
  role?: StaffRole;
  methods: SignInMethod[];
  stats: Me['stats'];
  createdAt: number;
  lastSeenAt: number;
  bannedUntil?: number;
  mutedUntil?: number;
  rankedBannedUntil?: number;
}
/** `until`: 0 lifts it, FOREVER never ends. POST /admin/players/:id  { player } */
export type AdminAction =
  | { action: 'ban' | 'mute' | 'rankedBan'; until: number }
  | { action: 'rename'; name: string }
  | { action: 'note'; text: string }
  | { action: 'signOut' };
/** GET /admin/players/:id/matches?after=  ranked matches */
export interface AdminMatches { matches: PlayedMatch[]; next?: string }

// --- Live games ---

export interface LiveGame {
  id: string;
  kind: MatchKind;
  private: boolean;
  phase: 'waiting' | 'playing' | 'finished';
  /** Never their cards: staff play too. */
  people: AdminPerson[];
  computers: number;
  score: [us: number, them: number];
  startedAt: number;
  lastMoveAt: number;
  /** Nothing happened for longer than any turn can take. */
  stuck: boolean;
}
/** GET /admin/games. `silent`: servers that did not answer in time. */
export interface AdminGames { games: LiveGame[]; silent: number }
// POST /admin/games/:id/end  { ok }  NOT_FOUND if no server runs it. Nobody wins

// --- Seasons ---

// GET /admin/seasons { seasons: Season[] }   POST /admin/seasons NewSeason { season }   PATCH /admin/seasons/:id Partial<NewSeason> { season }
export type AdminSeason = Season | NewSeason;

// --- The site ---

/** GET /admin/site  { site: SiteState }   PUT /admin/site SiteState { site } */
export interface SiteState {
  /** Shown to everyone in the game. Null: none. */
  message: SiteMessage | null;
  /** No new matches with other people. Running ones go on, and the computer can still be played. */
  paused: boolean;
  /** More bad words, besides those in the code. */
  words: string[];
}
export interface SiteMessage { ar: string; en: string }
/** Server to client: `site:notice`, after connecting and when it changes. */
export interface SiteNotice { message: SiteMessage | null; paused: boolean }

/** GET /admin/health */
export interface AdminHealth {
  servers: { id: string; release: string; startedAt: number; people: number; tables: number }[];
  silent: number;
  /** Milliseconds an answer took. Null: it did not answer. */
  databaseMs: number | null;
  sharedMs: number | null;
  queues: { ranked: number; quick: number };
  /** Problem reports from players that are not on GitHub yet. */
  waitingProblems: number;
}

// --- Test tools ---

/**
 * POST /admin/tools  { ok }  Only on the dev site, at the friendly or computer table where this tester sits.
 * NOT_FOUND: no match runs at their table. NOT_ALLOWED: the match counts for something.
 */
export type ToolUse =
  /** The computer plays the tester's turns until the round is over. */
  | { tool: 'autoRound' }
  /** Both below the target, from the side of the tester. */
  | { tool: 'score'; ours: number; theirs: number }
  | { tool: 'finish'; won: boolean };

// --- Team ---

/** GET /admin/team  { members }  the owner is not in it   GET /admin/team/find?id=  { person: TeamCandidate } */
export interface TeamMember extends AdminPerson { role: Exclude<StaffRole, 'owner'>; since: number; by: string }
/**
 * `login`: the account the role will be tied to, or null if there is none. `moved`: the role is tied to a login that
 * is gone, so it must be taken away before it can be given again.
 */
export interface TeamCandidate extends AdminPerson {
  login: { method: 'discord' | 'google'; id: string; label: string } | null;
  role?: StaffRole;
  moved?: boolean;
}
/** POST /admin/team  { members }   `role: null` takes it away. `login`: the id of the login that was shown, or ALREADY_DONE. Only on the real site: dev learns roles from there */
export interface TeamChange { id: string; role: Exclude<StaffRole, 'owner'> | null; login?: string }

// --- History ---

/** GET /admin/log?after=  { log, next } */
export interface AdminLogLine {
  at: number;
  by: AdminPerson;
  byRole?: StaffRole;
  about?: AdminPerson;
  action: LogAction;
  /** For `pause`: FOREVER, or 0 when playing goes on. */
  until?: number;
  oldName?: string;
  /** A note, the name of a season, or the message to everyone. */
  text?: string;
  role?: StaffRole | null;
}
export type LogAction = AdminAction['action'] | 'nothing' | 'undo' | 'role' | 'season' | 'message' | 'pause' | 'words' | 'endGame' | 'tool';
