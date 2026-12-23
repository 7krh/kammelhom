import {
  HYPE_EMOTE,
  QUICK_EMOTES,
  type BidActionType,
  type DoubleActionType,
  type HokmOpenMode,
  type MatchSettings,
  type PlayerReportReason,
  type ProjectType,
  type QaydClaim,
  type Seat,
  type Suit,
  type ViolationType,
} from '@kammelhom/engine';
import type { UserPreferences } from '../store/accounts.js';
import type { Parser } from './listen.js';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isSeat = (v: unknown): v is Seat => v === 0 || v === 1 || v === 2 || v === 3;
const isSuit = (v: unknown): v is Suit =>
  v === 'spades' || v === 'hearts' || v === 'diamonds' || v === 'clubs';
const shortString = (v: unknown): v is string => typeof v === 'string' && v.length <= 40;

/** Trims, drops invisible/control characters (used to fake names) and limits the length. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.slice(0, max * 4).replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === '\u200d' ? c : '')).trim().slice(0, max);
}

export const nothing: Parser<true> = () => true;

/** Tables a player in the menu needs even when the list is cut short. Older clients send nothing. */
export interface RoomsWanted {
  discordInstanceId?: string;
  leagueId?: string;
}

export const parseRoomsWanted: Parser<RoomsWanted> = (v) => {
  if (!isObject(v)) return {};
  return {
    discordInstanceId: cleanText(v.discordInstanceId, 64) || undefined,
    leagueId: cleanText(v.leagueId, 64) || undefined,
  };
};

export const parseSeat: Parser<Seat> = (v) => (isSeat(v) ? v : null);

export const parseCutIndex: Parser<number> = (v) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 32 ? v : null;

export const parseText =
  (max: number): Parser<string> =>
  (v) =>
    cleanText(v, max) || null;

export const parseEmote: Parser<string> = (v) =>
  typeof v === 'string' && (v === HYPE_EMOTE || QUICK_EMOTES.includes(v)) ? v : null;

/** Keeps only settings a player may choose, and only valid values. */
export const parseSettings: Parser<Partial<MatchSettings>> = (v) => {
  if (!isObject(v)) return null;
  const out: Partial<MatchSettings> = {};
  if (v.ruleMode === 'qayd' || v.ruleMode === 'guided') out.ruleMode = v.ruleMode;
  const t = v.turnTimeoutSec;
  if (t === 0 || t === 10 || t === 15 || t === 30) out.turnTimeoutSec = t;
  if (typeof v.targetScore === 'number' && Number.isFinite(v.targetScore)) {
    out.targetScore = Math.min(1000, Math.max(1, Math.round(v.targetScore)));
  }
  return out;
};

export interface JoinRequest {
  roomId: string;
  playerName: string;
  password: string;
  voiceActor: unknown;
  soloBots: boolean;
  isPrivate: boolean;
  spectate: boolean;
  /** Only take back the seat held before the connection dropped. */
  rejoin: boolean;
  discordInstanceId?: string;
  /** Opens a table of a season that players made themselves. */
  leagueId?: string;
  settings: Partial<MatchSettings>;
  /** Whoever opens a table sends its settings. A code alone must belong to a table that exists. */
  mayOpen: boolean;
}

export const parseJoin: Parser<JoinRequest> = (v) => {
  if (!isObject(v)) return null;
  const roomId = cleanText(v.roomId, 64).toUpperCase().replace(/[^\p{L}\p{N}_-]/gu, '');
  return {
    roomId,
    playerName: cleanText(v.playerName, 28),
    password: cleanText(v.password, 24),
    voiceActor: v.voiceActor,
    soloBots: v.soloBots === true,
    isPrivate: v.isPrivate === true,
    spectate: v.spectate === true,
    rejoin: v.rejoin === true,
    discordInstanceId: cleanText(v.discordInstanceId, 64) || undefined,
    leagueId: cleanText(v.leagueId, 64) || undefined,
    settings: parseSettings(v.settings) ?? {},
    mayOpen: !roomId || isObject(v.settings),
  };
};

export const parseQuickJoin: Parser<{ playerName: string }> = (v) => ({
  playerName: isObject(v) ? cleanText(v.playerName, 28) : '',
});

export const parseSetSeat: Parser<{ seat: Seat; to: 'open' | 'bot' }> = (v) =>
  isObject(v) && isSeat(v.seat) && (v.to === 'open' || v.to === 'bot') ? { seat: v.seat, to: v.to } : null;

export const parseAnswer: Parser<{ offerId: string; accept: boolean }> = (v) =>
  isObject(v) && shortString(v.offerId) && typeof v.accept === 'boolean' ? { offerId: v.offerId, accept: v.accept } : null;

const REPORT_REASONS: readonly unknown[] = ['cheating', 'bot', 'left', 'abuse'] satisfies PlayerReportReason[];

export const parsePlayerReport: Parser<{ seat: Seat; reason: PlayerReportReason }> = (v) =>
  isObject(v) && isSeat(v.seat) && REPORT_REASONS.includes(v.reason)
    ? { seat: v.seat, reason: v.reason as PlayerReportReason }
    : null;

export const parseProfile: Parser<{ displayName: string }> = (v) =>
  isObject(v) ? { displayName: cleanText(v.displayName, 32) } : null;

/** Field values are checked one by one in `Accounts.updatePreferences`. */
export const parsePreferences: Parser<Partial<UserPreferences>> = (v) =>
  isObject(v) ? (v as Partial<UserPreferences>) : null;

export const parseBid: Parser<{ action: BidActionType; suit?: Suit }> = (v) => {
  if (!isObject(v) || !shortString(v.action)) return null;
  if (v.suit !== undefined && !isSuit(v.suit)) return null;
  return { action: v.action as BidActionType, suit: v.suit };
};

export const parseDouble: Parser<{ action: DoubleActionType; openMode?: HokmOpenMode }> = (v) => {
  if (!isObject(v) || !shortString(v.action)) return null;
  const m = v.openMode;
  if (m !== undefined && m !== 'open' && m !== 'closed') return null;
  return { action: v.action as DoubleActionType, openMode: m };
};

const parseCounts = (v: unknown): Partial<Record<ProjectType, number>> | null => {
  if (!isObject(v)) return null;
  const out: Partial<Record<ProjectType, number>> = {};
  for (const type of ['sira', '50', '100', '400'] as ProjectType[]) {
    const n = v[type];
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[type] = Math.min(n, 2);
  }
  return out;
};

export type ProjectInput = string[] | Partial<Record<ProjectType, number>>;

export const parseProjects: Parser<ProjectInput> = (v) =>
  Array.isArray(v) ? (v.length <= 8 && v.every(shortString) ? v : null) : parseCounts(v);

export interface PlayRequest {
  cardId: string;
  projects?: ProjectInput;
  declareEkka: boolean;
}

export const parsePlay: Parser<PlayRequest> = (v) => {
  if (shortString(v)) return { cardId: v, declareEkka: false };
  if (!isObject(v) || !shortString(v.cardId)) return null;
  const counts = parseCounts(v.projectCounts);
  const ids = Array.isArray(v.projectIds) ? parseProjects(v.projectIds) : null;
  const projects = counts && Object.keys(counts).length > 0 ? counts : ids;
  return { cardId: v.cardId, projects: projects ?? undefined, declareEkka: v.declareEkka === true };
};

export const parseClaim: Parser<QaydClaim> = (v) => {
  if (!isObject(v) || !isSeat(v.offenderSeat)) return null;
  const trick = v.trickIndex;
  if (typeof trick !== 'number' || !Number.isInteger(trick) || trick < 0 || trick > 7) return null;
  if (![v.violationType, v.playedCardId, v.proofCardId].every((x) => x === undefined || shortString(x))) {
    return null;
  }
  return {
    trickIndex: trick,
    offenderSeat: v.offenderSeat,
    violationType: v.violationType as ViolationType | undefined,
    playedCardId: v.playedCardId as string | undefined,
    proofCardId: v.proofCardId as string | undefined,
  };
};

export const parseQuickQayd: Parser<'wrong_sawa' | 'wrong_ekka'> = (v) =>
  v === 'wrong_sawa' || v === 'wrong_ekka' ? v : null;
