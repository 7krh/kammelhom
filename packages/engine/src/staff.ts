import type { DayNumbers, League, MatchKind, Me, NewSeason, OnlineError, PlayedMatch, PlayerReportReason, ProblemReport, Season, SignInMethod, TicketKind } from './online.js';
import type { ClientMatchView, DoubleLevel, GameMode, RoundOutcome, Seat, Suit, Team } from './types.js';

/** What the admin page and the server say to each other, under /api/admin. Only with a staff sign-in. */

export type StaffRole = 'owner' | 'admin' | 'moderator' | 'tester';
/** From the lowest to the highest. Staff act only on people below them. */
export const STAFF_RANKS: readonly StaffRole[] = ['tester', 'moderator', 'admin', 'owner'];

/**
 * `punish`: decide reports. `players`: find anybody and act on them. `log`: everybody's actions, not only one's own.
 * `tools`: test tools, which exist only on the dev site.
 * `watch`: look at a running game as a spectator, unseen. `pastGames`: search finished ones.
 * `settings`: how the game itself plays, and posts on Discord.
 * `ranks`: change ranked points and undo ranked matches.
 * `networks`: from which country and network somebody plays, and who else does.
 * `devSite`: turn the dev site on and off, from the real site.
 * `restart`: start all game servers again.
 * `support`: read and answer what players write to the team.
 */
export type StaffAction =
  | 'overview' | 'health' | 'reports' | 'players' | 'games' | 'endGames' | 'seasons' | 'site' | 'log' | 'team' | 'tools' | 'devSite' | 'watch' | 'pastGames' | 'ranks' | 'settings' | 'networks' | 'restart' | 'support';

const ADMIN: readonly StaffAction[] = [
  'overview', 'health', 'reports', 'players', 'games', 'endGames', 'seasons', 'site', 'log', 'tools', 'watch', 'pastGames', 'support',
];
const ALLOWED: Record<StaffRole, readonly StaffAction[]> = {
  owner: [...ADMIN, 'team', 'devSite', 'ranks', 'settings', 'networks', 'restart'],
  admin: ADMIN,
  moderator: ['overview', 'reports', 'games', 'watch'],
  tester: ['overview', 'health', 'tools'],
};
export const staffCan = (role: StaffRole, action: StaffAction): boolean => ALLOWED[role].includes(action);

/** The year 2100 stands for "for good". */
export const FOREVER = Date.UTC(2100, 0, 1);
/** The longest a moderator may ban or mute. */
export const MODERATOR_LONGEST_MS = 7 * 86_400_000;
/** Roles, seasons and penalties longer than a moderator may give need a staff sign-in this recent, else FRESH_SIGN_IN. */
export const STAFF_FRESH_MS = 15 * 60_000;
/** Warnings count for this long. After `WARNINGS_FULL` of them the page proposes a penalty; nothing happens by itself. */
export const WARNING_MS = 90 * 86_400_000;
export const WARNINGS_FULL = 3;
/** How many players one request may act on. */
export const MANY_PLAYERS = 20;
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
export interface AdminOverview {
  people: number;
  tables: number;
  reports: number;
  moreReports: boolean;
  /** Players who wait for an answer. Only with `support`. */
  tickets?: number;
  days: DayNumbers[];
  /** No game server gave a sign of life lately. `seenAt`: when one last did. */
  offline?: boolean;
  seenAt?: number;
}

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
  /** The finished game it is from, for those who may search them. It may still be running. */
  game?: string;
  decision?: ReportDecision;
}
export interface ReportDecision { by: string; at: number; action: 'nothing' | 'warn' | 'ban' | 'mute' | 'rename'; until?: number; canUndo: boolean }
export interface EarlierReport { at: number; reason: PlayerReportReason; action?: ReportDecision['action'] }
/** GET /admin/reports?after=&closed=1  { reports: AdminReport[], next? }  open ones oldest first, closed ones newest first */
/** GET /admin/reports/:id  { report: AdminReportDetail } */
export interface AdminReportDetail extends AdminReport {
  player: Pick<AdminPlayer, 'guest' | 'role' | 'stats' | 'createdAt' | 'bannedUntil' | 'mutedUntil' | 'warnings'>;
  earlier: EarlierReport[];
  log: AdminLogLine[];
}
/** POST /admin/reports/:id/decide  { report }  ALREADY_DONE if somebody else was faster */
export type AdminDecision = { action: 'nothing' } | { action: 'warn'; text: string } | { action: 'ban' | 'mute'; until: number } | { action: 'rename'; name: string };
// POST /admin/reports/:id/undo  { report }

// --- Support ---

export interface AdminTicket {
  id: string;
  kind: TicketKind;
  by: AdminPerson;
  guest: boolean;
  /** How it begins. */
  text: string;
  /** Since when it waits, or when it was finished. */
  at: number;
}
/** GET /admin/support?closed=1&after=  { tickets, next? }  waiting ones oldest first, finished ones newest first */
/** GET /admin/support/:id  { ticket } */
export interface AdminTicketDetail extends AdminTicket {
  waiting: boolean;
  lines: { at: number; text: string; /** Who of the team wrote it. */ staff?: string }[];
  /** Players never see these. */
  notes: { at: number; by: string; text: string }[];
  details: ProblemReport['details'];
  /** Missing when the account is gone. */
  player?: AdminPlayer;
  /** The player asked to delete the account. */
  leaving?: true;
  /** It was made public. The link comes a moment later. */
  published?: true;
  issue?: string;
  /** Give it back with every action. ALREADY_DONE if it changed meanwhile. */
  v: number;
}
// All answer { ticket }:
// POST /admin/support/:id/answer { v, text }   finishes it, until the player writes again
// POST /admin/support/:id/close | /reopen { v }
// POST /admin/support/:id/note { v, text }
// POST /admin/support/:id/publish { v, text }  owner, fresh sign-in. The first line becomes the title on GitHub

// --- Players ---

export type PlayerFilter = 'all' | 'online' | 'members' | 'guests' | 'banned' | 'muted' | 'warned' | 'followed' | 'team';
export type PlayerSort = 'seen' | 'new' | 'played' | 'name';
/**
 * GET /admin/players?show=&sort=&name=&after=  everybody, a page at a time. `name` is any part of it, or a whole account id.
 * `counts` leaves `name` out.
 */
export interface AdminPlayers { players: AdminPlayer[]; next?: number; total: number; counts: Record<PlayerFilter, number> }
/** GET /admin/players/:id  { player, log, reports: EarlierReport[] } */
export interface AdminPlayer extends AdminPerson {
  guest: boolean;
  role?: StaffRole;
  methods: SignInMethod[];
  stats: Me['stats'];
  createdAt: number;
  lastSeenAt: number;
  bannedUntil?: number;
  mutedUntil?: number;
  pictureHidden?: boolean;
  /** When they were warned, as long as it counts. */
  warnings?: number[];
  /** On the list of players the staff keep an eye on. Players never see it. */
  followed?: boolean;
  rankedBannedUntil?: number;
  online?: boolean;
  /** Sits at a table of this kind now, and its code. */
  playing?: MatchKind;
  room?: string;
}
/** `until`: 0 lifts it, FOREVER never ends. POST /admin/players/:id  { player } */
export type AdminAction =
  | { action: 'ban' | 'mute' | 'rankedBan'; until: number; /** The player reads it. */ reason?: string }
  | { action: 'rename'; name: string }
  | { action: 'note'; text: string }
  /** Shown to this player in the menu until they close it. */
  | { action: 'tell'; text: string }
  /** Like `tell`, and it counts. ALREADY_DONE for both while the player has not read what a penalty or a warning said. */
  | { action: 'warn'; text: string }
  | { action: 'follow' | 'unfollow' }
  /** Of the running season, only with `ranks`. The player reads `text`. NOT_FOUND without a rank. */
  | { action: 'points'; points: number; text: string }
  | { action: 'resetRank'; text: string }
  /** Also hides the next picture from Discord or Google. `showPicture` allows it again, from the next sign-in. */
  | { action: 'hidePicture' | 'showPicture' }
  | { action: 'signOut' }
  /** Out of the table where they sit now, as if they left. NOT_FOUND if they sit at none. */
  | { action: 'kick' };
/** POST /admin/players/many { ids, what }  { failed }  the same for up to MANY_PLAYERS players */
export type ManyAction = Extract<AdminAction, { action: 'ban' | 'mute' | 'rankedBan' | 'warn' | 'tell' | 'follow' | 'unfollow' }>;
export interface ManyDone { failed: { id: string; code: OnlineError }[] }
/** GET /admin/players/:id/more  `rank`: null without a match this season. `friends`: from the finished games that are kept. */
export interface AdminPlayerMore {
  rank: { season: string; points: number; games: number; wins: number; placementsLeft: number } | null;
  leagues: Pick<League, 'name' | 'mine' | 'members' | 'status'>[];
  friends: { person: AdminPerson; together: number; against: number }[];
}
/** GET /admin/players/:id/matches?after=  ranked matches */
export interface AdminMatches { matches: PlayedMatch[]; next?: string }

// --- Live games ---

export interface LiveGame {
  /** The code of the table. Empty for moderators at private tables of friends, which are not theirs to enter. */
  id: string;
  /** What it is called among the finished games, once it began. */
  record?: string;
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
/**
 * GET /admin/games/:id/watch  what a spectator sees, never a hidden card. Ask again for news: nobody at the table notices.
 * Also a game the reader plays in, because it shows less than their own seat. NOT_ALLOWED: a private table, for moderators.
 */
export interface WatchedGame { match: ClientMatchView; meta: unknown; game: LiveGame }

// --- Live, straight from a game server ---

/**
 * POST /admin/live-pass { roomId? }  { pass }  with `games`, or with a roomId `watch`. It opens a connection within a
 * minute: Socket.IO namespace `/staff`, path /socket.io, `auth: { pass }`. Every new connection asks for a new pass.
 * Not let in: `connect_error`, its message is a StaffOver code. Nothing is sent from the page to the server.
 */
export interface LivePass { pass: string }
/**
 * Server to client. Without a roomId: `staff:overview` StaffOverview and `staff:games` AdminGames, whenever they change.
 * With one: `staff:watched` WatchedGame at every change. `staff:over` StaffOver comes last, then the server hangs up.
 */
export interface StaffOverview { people: number; tables: number; waiting: { ranked: number; quick: number } }
/**
 * NOT_FOUND: the game is gone. NOT_ALLOWED: a private table for moderators, or the role or sign-in is over.
 * UNAVAILABLE: ask for a new pass and try again. LIMIT: too many open pages.
 */
export interface StaffOver { code: Extract<OnlineError, 'NOT_FOUND' | 'NOT_ALLOWED' | 'UNAVAILABLE' | 'LIMIT'> }

// --- Finished games, kept for 90 days ---

/** Between at least two people. `winner` is null when nobody won. */
export interface FinishedGame {
  id: string;
  kind: MatchKind;
  private: boolean;
  people: (AdminPerson & { seat: Seat; left?: boolean })[];
  computers: number;
  score: [us: number, them: number];
  winner: Team | null;
  startedAt: number;
  endedAt: number;
}
/** GET /admin/past-games?player=&with=&day=&kind=&after=  `player` and `with` are account ids, `day` like 2026-12-24 */
export interface FinishedGames { games: FinishedGame[]; next?: string }
export interface FinishedRound {
  mode: GameMode;
  trump: Suit | null;
  buyer: Seat;
  double: DoubleLevel;
  points: [us: number, them: number];
  total: [us: number, them: number];
  outcome: RoundOutcome;
}
/** GET /admin/past-games/:id  { game } */
export interface FinishedGameDetail extends FinishedGame {
  target: number;
  rounds: FinishedRound[];
  /** Ranked: staff took it back, and nobody won or lost points. */
  undone?: boolean;
  canUndo?: boolean;
  /** Ranked: points before and after, by account id. */
  points?: Record<string, [before: number, after: number]>;
  /** Only those the reader may judge. */
  reports: { id: string; at: number; about: AdminPerson; reason: PlayerReportReason; action?: ReportDecision['action'] }[];
}

// GET /admin/past-games/:id/replay  SavedReplay

// POST /admin/past-games/:id/undo  { ok }  with `ranks`, a ranked match of the running season

// POST /admin/games/:id/say { text }  { ok }  a line in the chat of the table
// POST /admin/games/:id/end  { ok }  NOT_FOUND if no server runs it. Nobody wins

// --- Signs that something is wrong. Nothing happens by itself ---

/** `others`: accounts that played from the same network. `crowded`: too many to mean anything. */
export interface AdminNetwork { country?: string; firstAt: number; lastAt: number; others: AdminPerson[]; crowded: boolean }
/** GET /admin/players/:id/networks, with `networks`. Players of the Activity have none. */
export interface AdminNetworks { networks: AdminNetwork[] }

/** So many ranked matches against each other, and so much of them won by one side, look arranged. */
export const DUELS_MANY = 8;
export const DUELS_ONE_SIDED = 0.9;
export interface OddPair { id: string; winner: AdminPerson; loser: AdminPerson; games: number; wins: number; sameNetwork?: boolean }
/** GET /admin/odd-pairs, with `players`. `sameNetwork` only with `networks` */
export interface OddPairs { pairs: OddPair[] }
// POST /admin/odd-pairs/ok { id }  { ok }  counts them from zero again

// --- Seasons ---

// GET /admin/seasons { seasons: Season[] }   POST /admin/seasons NewSeason { season }   PATCH /admin/seasons/:id Partial<NewSeason> { season }
export type AdminSeason = Season | NewSeason;

// --- The site ---

/** GET /admin/site  { site: SiteState }   PUT /admin/site SiteState { site } */
export interface SiteState {
  /** Shown to everyone in the game. Null: none. */
  message: SiteMessage | null;
  /** Ways to play with others that start no new matches. Running ones go on, and the computer can always be played. */
  closed: PlayMode[];
  /** More bad words, besides those in the code. */
  words: string[];
  /** Only the owner changes it. Counts for new matches and searches. Left out of a PUT, it stays. */
  play: PlaySettings;
  /** What comes and goes by itself. Left out of a PUT, they stay. */
  plans: SitePlan[];
}
export interface PlaySettings {
  /** When ranked is open, whole hours in Riyadh. `to` can be the next morning. Null: always. */
  rankedHours: { from: number; to: number } | null;
  /** Seconds for a turn in ranked and quick play. */
  turnSec: (typeof TURN_SECONDS)[number];
  /** The longest anybody waits for people before computers take the empty seats, in seconds. */
  fillSec: (typeof FILL_SECONDS)[number];
}
export const TURN_SECONDS = [10, 15, 30] as const;
export const FILL_SECONDS = [5, 10, 15, 30, 60] as const;
/** From `from` to `until`: a message, a pause, or both. Its message goes before the usual one. */
export interface SitePlan { id: string; from: number; until: number; message: Pick<SiteMessage, 'ar' | 'en'> | null; closed: PlayMode[] }
export const MOST_PLANS = 10;
/** `friends`: tables with a code, also those of leagues. */
export type PlayMode = 'quick' | 'ranked' | 'friends';
export const PLAY_MODES: readonly PlayMode[] = ['quick', 'ranked', 'friends'];
/** `until`: when it goes away by itself. */
export interface SiteMessage { ar: string; en: string; until?: number }
/** Server to client: `site:notice`, after connecting and when it changes. */
export interface SiteNotice { message: SiteMessage | null; closed: PlayMode[] }

/** GET /admin/discord { canPost }   POST /admin/discord DiscordPost { ok }  in the updates room. NOT_CONFIGURED on a site without it */
export interface DiscordPost { ar: { title: string; points: string[] }; en: { title: string; points: string[] } }

/** GET /admin/errors { errors }  what went wrong on the servers in the last 14 days   POST /admin/errors/:id/done { ok } */
export interface ServerError { id: string; text: string; count: number; firstAt: number; lastAt: number; release: string }
/** GET /admin/problems?after= { problems, next? }  what players sent, newest first. `issue`: where it is on GitHub */
export interface SentProblem { id: string; at: number; kind: ProblemReport['kind']; text: string; error?: string; version: string; device: string; count?: number; issue?: string }

/** GET /admin/health */
export interface AdminHealth {
  servers: { id: string; release: string; startedAt: number; people: number; tables: number }[];
  silent: number;
  /** Milliseconds an answer took. Null: it did not answer. */
  databaseMs: number | null;
  /** Left out where it cannot be measured, as on Lambda. */
  sharedMs?: number | null;
  queues: { ranked: number; quick: number };
  /** Problem reports from players that are not on GitHub yet. */
  waitingProblems: number;
}

/**
 * GET /admin/dev-site, only on the real site. POST /admin/dev-site { awake }  { ok }  ALREADY_DONE while it changes.
 * `canSwitch`: false without a key for GitHub. Then `page` is where to do it by hand.
 */
export interface DevSite { awake: boolean; changing: boolean; canSwitch: boolean; page: string }

// POST /admin/restart  { ok }  with `restart` and a fresh sign-in: new game servers replace the old ones. LIMIT with
// `retryAt` within five minutes of the last time. NOT_CONFIGURED where there is nothing to restart

/**
 * POST /admin/game-server { on }  { ok }  Only on the dev site, with `restart`: its game server goes off or on, in about
 * a minute. `asleep`: nothing changed, because dev sleeps. `wakePage` is where to wake it.
 */
export interface GameServerSwitched { asleep: boolean; wakePage: string }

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
  /** A note, a reason, a message, the name of a season, or what was paused. */
  text?: string;
  role?: StaffRole | null;
  /** Ranked points before and after. */
  points?: [before: number, after: number];
  /** The finished game it was about. */
  game?: string;
}
export type LogAction = AdminAction['action'] | 'nothing' | 'undo' | 'role' | 'season' | 'message' | 'pause' | 'words' | 'say' | 'endGame' | 'tool' | 'devSite' | 'watch' | 'undoMatch' | 'play' | 'plan' | 'discord' | 'restart' | 'answer' | 'closeTicket' | 'openTicket' | 'publish';
