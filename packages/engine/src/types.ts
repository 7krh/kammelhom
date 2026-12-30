export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
export type Rank = '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';

export interface Card {
  id: string; // e.g. "A-spades"
  suit: Suit;
  rank: Rank;
}

/**
 * Counter-clockwise seat indexing (Saudi Baloot):
 * 0 = South (أسفل), 1 = Right (يمين), 2 = North (أعلى), 3 = Left (يسار)
 * Teams: 'us' (لنا) = seats 0 & 2, 'them' (لهم) = seats 1 & 3
 */
export type Seat = 0 | 1 | 2 | 3;
export type Team = 'us' | 'them';

export type GameMode = 'sun' | 'hokm';
export type DoubleLevel = 1 | 2 | 3 | 4 | 'gahwa';
export type HokmOpenMode = 'open' | 'closed';
export type RuleMode = 'qayd' | 'guided';

export type ProjectType = 'sira' | '50' | '100' | '400';
export type ProjectCounts = Record<ProjectType, number>;

export interface Project {
  id: string;
  type: ProjectType;
  cards: Card[];
  seat: Seat;
  abnat: number; // 20, 50, 100, 400 (raw project value)
  isFourOfAKind: boolean;
  topRankOrder: number; // 0..7 in sequence order 7..A
  suit?: Suit;
}

export type ViolationType =
  | 'NO_FOLLOW_SUIT'   // قاطع (صن أو حكم)
  | 'NO_TRUMP_CUT'     // ما دق بحكم
  | 'NO_OVERTRUMP'     // ما كبر بحكم
  | 'CLOSED_HOKM_LEAD' // ربع في الدبل
  | 'WRONG_EKKA'       // إكة خاطئة
  | 'WRONG_SAWA';      // سوا خطأ

export interface ViolationRecord {
  id: string;
  trickIndex: number;
  offenderSeat: Seat;
  playedCard: Card;
  type: ViolationType;
  requiredCards: Card[];
  reasonAr: string;
}

export interface TrickPlay {
  seat: Seat;
  card: Card;
  declaredEkka?: boolean;
}

export interface CompletedTrick {
  index: number;
  leadSeat: Seat;
  plays: TrickPlay[];
  winnerSeat: Seat;
  abnat: number;
}

export type Phase =
  | 'waiting'
  | 'cutting'
  | 'bidding_r1'
  | 'kasho' // the caller's cards lie open for a moment, then the same dealer deals again
  | 'bidding_hokm_confirm'
  | 'bidding_r2'
  | 'doubling'
  | 'playing'
  | 'sawa_pending'
  | 'qayd_review'
  | 'qayd_verdict'
  | 'round_over'
  | 'match_over';

/**
 * Bidding + doubling sub-state machine
 * All bidding and doubling occurs on 5-card hands before dealing the remaining 3 cards.
 */
export type BiddingPhase =
  | 'r1_fresh'
  | 'r2_fresh'
  | 'hokm_ask'
  | 'kasho_ask' // someone bought before this player's first turn, and they hold a كاشو
  | 'hokm_confirm'
  | 'qablak'
  | 'double_open_choice'
  | 'triple'
  | 'four'
  | 'four_open_choice'
  | 'qahwa'
  | 'hokm2_suit'
  | 'hokm2_double' // the suit is named and nobody doubled before: the other team is asked once more
  | 'sun_double'
  | 'settled';

export type BidActionType =
  | 'hokm'
  | 'sun'
  | 'ashkal'
  | 'pass'
  | 'wala'
  | 'hokm2'
  | 'confirm_hokm'
  | 'to_sun'
  | 'qablak'
  | 'double'
  | 'hokm_open'
  | 'hokm_close'
  | 'triple'
  | 'four'
  | 'qahwa'
  | 'name_suit'
  | 'kasho';

export interface BidRecord {
  seat: Seat;
  round: 1 | 2;
  action: BidActionType;
  suit?: Suit;
}

export type DoubleActionType =
  | 'pass'
  | 'double'
  | 'three'
  | 'triple'
  | 'four'
  | 'gahwa'
  | 'qahwa'
  | 'hokm_open'
  | 'hokm_close';

export interface QablakPending {
  /** Seat that called Sun / Ashkal / To Sun */
  originalSeat: Seat;
  /** Opponent currently asked; always earlier than `originalSeat` in bid order */
  eligibleSeat: Seat;
  /** Remaining earlier opponents still to be asked after `eligibleSeat` */
  queue: Seat[];
  /** Seats that already declined in this chain (never asked twice) */
  declinedSeats: Seat[];
  /** True if the buy being stolen is Ashkal (floor card goes to buyer's partner) */
  ashkalUsed: boolean;
  /** Asking round context (1 or 2) for pass/wala voice & label */
  biddingRound: 1 | 2;
}

export interface AllowedBiddingView {
  actions: BidActionType[];
  suits: Suit[];
}

export interface QaydClaim {
  trickIndex?: number;
  offenderSeat?: Seat;
  violationType?: ViolationType;
  playedCardId?: string; // Pink card (الورقة التي تم الغش بها)
  proofCardId?: string;  // Green card (الورقة الدليل من أكلة لاحقة أو من يد الخصم المكشوفة)
}

export interface QaydResult {
  accuserSeat: Seat;
  accuserTeam: Team;
  claim: QaydClaim;
  valid: boolean;
  violationType?: ViolationType;
  offendingCardId?: string;
  proofCardId?: string;
  matchedViolation?: ViolationRecord;
  summaryAr: string;
}

export interface QaydSession {
  accuserSeat: Seat;
  previousPhase: 'playing' | 'sawa_pending';
  openedAt: number;
  deadlineAt: number;
}

export interface PendingSawa {
  seat: Seat;
  calledAt: number;
  deadlineAt: number;
}

export interface Callout {
  id: string;
  seat: Seat;
  text: string;
  kind: 'bid' | 'double' | 'project' | 'baloot' | 'ekka' | 'qayd' | 'sawa' | 'kasho' | 'kaboot' | 'info';
  /** The id of an emote. `text` says the same in words. */
  emote?: string;
  createdAt: number;
}

export type RoundOutcome =
  | 'normal'
  | 'khosara'
  | 'kaboot'
  | 'gahwa'
  | 'qayd_valid'
  | 'qayd_false'
  | 'sawa';

export interface ProjectSummaryItem {
  type: ProjectType | 'baloot';
  labelAr: string;
  abnat: number;
  team: Team;
}

export interface RoundSummary {
  roundNumber: number;
  mode: GameMode;
  trumpSuit: Suit | null;
  buyerSeat: Seat;
  buyerTeam: Team;
  doubleLevel: DoubleLevel;
  hokmOpenMode: HokmOpenMode;
  trickAbnatUs: number; // trick cards only (excluding 10 أرض)
  trickAbnatThem: number;
  ardTeam: Team | null; // winner of Trick 8 (10 الأرض)
  abnatUs: number; // total abnat including الأرض
  abnatThem: number;
  projectItems: ProjectSummaryItem[];
  projectPointsUs: number;
  projectPointsThem: number;
  balootPointsUs: number;
  balootPointsThem: number;
  pointsUs: number;
  pointsThem: number;
  totalUsAfter: number;
  totalThemAfter: number;
  buyerSucceeded: boolean;
  outcome: RoundOutcome;
  outcomeLabelAr: string;
  qaydResult?: QaydResult;
}

/** From beginner to the best there is. */
export type BotLevel = 1 | 2 | 3 | 4 | 5;
/** How easily a computer player buys and doubles. */
export type BotStyle = 'calm' | 'balanced' | 'bold';

export interface SeatPlayer {
  seat: Seat;
  id: string;
  name: string;
  avatarUrl?: string;
  voiceActor?: string;
  isBot: boolean;
  /** Of a computer player with a character. */
  level?: BotLevel;
  style?: BotStyle;
  connected: boolean;
  /** Before the match only: nobody sits here yet. `isBot` is true too, so code that looks for people skips it. */
  open?: boolean;
}

export interface MatchSettings {
  ruleMode: RuleMode; // 'qayd' (اللعب الحر بالقيد) or 'guided' (لعب محدود)
  targetScore: number; // default 152
  turnTimeoutSec: number; // 0 = unlimited, 10, 15, 30
  sunDoubleAt100Only: boolean; // Default true
  enableDeckCut: boolean; // default false
}

export interface RoundState {
  roundNumber: number;
  /** Increments on every deal, including كاشو / all-ولا redeals that keep `roundNumber` */
  dealNumber: number;
  dealerSeat: Seat;
  deckRemaining: Card[]; // remaining 11 cards until bidding finishes
  floorCard: Card | null;
  hands: Record<Seat, Card[]>;
  initialHands: Record<Seat, Card[]>; // immutable 8-card snapshot for Trick-1 project validation
  // Bidding (state machine on 5-card hands)
  biddingPhase: BiddingPhase;
  biddingRound: 1 | 2;
  r1FreshCount: number;
  r2FreshCount: number;
  turnSeat: Seat;
  bids: BidRecord[];
  /** The purchase that waits while players who had no turn yet may still call كاشو. */
  kashoAsk?: { by: Seat; action: 'sun' | 'ashkal' | 'double' } | null;
  /** Who called كاشو, while their cards lie open. */
  kashoSeat: Seat | null;
  hokmBidderSeat: Seat | null;
  hokmAskQueue: Seat[];
  hokm2Pending: boolean;
  qablakPending: QablakPending | null;
  tentativeHokmSeat: Seat | null; // mirrors hokmBidderSeat for SeatBadge compatibility
  tentativeHokmSuit: Suit | null; // floor suit in R1 Hokm, null until hokm2_suit naming in R2
  mode: GameMode | null;
  trumpSuit: Suit | null;
  buyerSeat: Seat | null;
  buyerTeam: Team | null;
  ashkalUsed: boolean;
  // Doubling
  doubleLevel: DoubleLevel;
  hokmOpenMode: HokmOpenMode;
  doublerSeat: Seat | null; // exact defender who initiated Double (owns Four & open/closed)
  doubleTurnSeat: Seat | null;
  doublePassedSeats: Seat[];
  awaitingOpenClosedChoice: boolean;
  // Projects & Baloot
  availableProjects: Record<Seat, Project[]>; // server-side only (never leaked as UI hints)
  announcedProjectCounts: Record<Seat, ProjectCounts>; // Trick-1 announced counts
  declaredProjects: Record<Seat, Project[]>; // validated Trick-1 declared projects
  projectsResolved: boolean;
  winningProjectsTeam: Team | null;
  winningProjects: Project[];
  placedProjectSeats: Seat[]; // winning seats that placed/revealed their cards on Trick 2
  balootHolderSeat: Seat | null;
  balootDeclaredCount: number; // 0, 1 (silent), 2 ("بلوت!" called once when both K & Q placed)
  // Tricks
  currentTrickIndex: number; // 0..7
  currentTrickLead: Seat;
  currentTrick: TrickPlay[];
  completedTricks: CompletedTrick[];
  lastCompletedTrick: CompletedTrick | null;
  awaitingLastTrickFinalize: boolean; // 5s / all-tap last-trick hold before `round_over`
  // Sawa (Free mode challenge window)
  pendingSawa: PendingSawa | null;
  // Qayd
  violations: ViolationRecord[];
  qaydSession: QaydSession | null;
  qaydResult: QaydResult | null;
  // Round end
  summary: RoundSummary | null;
}

export interface MatchState {
  roomId: string;
  phase: Phase;
  settings: MatchSettings;
  players: Record<Seat, SeatPlayer>;
  scoreUs: number;
  scoreThem: number;
  winnerTeam: Team | null;
  history: RoundSummary[];
  callouts: Callout[];
  round: RoundState | null;
}

export interface ClientRoundView
  extends Omit<
    RoundState,
    'deckRemaining' | 'hands' | 'initialHands' | 'violations' | 'availableProjects'
  > {
  myHand: Card[];
  handCounts: Record<Seat, number>;
  /** Populated only when cards are officially revealed (kasho: the caller's only, sawa_pending, qayd_review, qayd_verdict, round_over, match_over) */
  revealedHands: Partial<Record<Seat, Card[]>>;
  /** Never leaks unannounced projects to client. Only contains placed winning projects on Trick 2+. */
  placedProjectsBySeat: Partial<Record<Seat, Project[]>>;
  /** Valid bidding/doubling actions for viewerSeat in the current authoritative state (empty if not viewer's turn) */
  allowedBidding: AllowedBiddingView;
  /** True in Limited mode only when guaranteed; true in Free mode whenever on lead (no hints) */
  canClaimSawaNow: boolean;
  /** True in Free Hokm when viewer is leading a trick and holds more than plain Aces (can optionally declare Ekka manually). */
  canDeclareEkkaNow: boolean;
  legalCardIds: string[]; // used only in guided mode
}

export interface ClientMatchView extends Omit<MatchState, 'round'> {
  viewerSeat: Seat;
  round: ClientRoundView | null;
}

export function nextSeat(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

export function prevSeat(seat: Seat): Seat {
  return ((seat + 3) % 4) as Seat;
}

export function partnerOf(seat: Seat): Seat {
  return ((seat + 2) % 4) as Seat;
}

export function teamOf(seat: Seat): Team {
  return seat % 2 === 0 ? 'us' : 'them';
}

export function opponentTeam(team: Team): Team {
  return team === 'us' ? 'them' : 'us';
}
