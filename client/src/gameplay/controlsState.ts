import {
  BidActionType,
  BiddingPhase,
  ClientMatchView,
  SAWA_MAX_CARDS_ERROR_AR,
  SUIT_NAMES_AR,
  Suit,
  prevSeat,
  teamOf,
} from '@kammelhom/engine';
import { CatchButtonsState, computeCatchButtonsState } from './qaydState';

export interface ControlLocalState {
  isSpectator?: boolean;
  isOffline?: boolean;
  isAfkReplaced?: boolean;
  trickRevealActive?: boolean;
  /** User preference: Bidding predetermination (`تحديد شراء مسبق`). Default false. */
  biddingPredetermination?: boolean;
  /** User preference: Show Sawa confirmation panel before emitting `game:sawa`. Default true. */
  sawaConfirmation?: boolean;
  /** Local one-shot manual Ekka arming for Free Hokm lead plays. */
  manualEkkaArmed?: boolean;
  /** Open trays driven alongside authoritative gates (no stale timers). */
  catchPanelOpen?: boolean;
  projectsPanelOpen?: boolean;
  sawaPanelOpen?: boolean;
  /** Separate Special/Fire Sawa model (never merged into standard Sawa). */
  specialSawaSupported?: boolean;
  isFireModeActive?: boolean;
  userAces?: number;
  effectiveSpecialSawaPrice?: number | null;
}

export interface BiddingButtonItem {
  action: BidActionType;
  suit?: Suit;
  labelAr: string;
  testId: string;
  voiceClip: string;
  enabled: boolean;
}

export interface PlannedBidSelection {
  biddingPhase: 'r1_fresh' | 'r2_fresh' | 'hokm_ask' | 'hokm2_double' | 'sun_double';
  action: BidActionType;
  suit?: Suit;
}

export interface BiddingControlsState {
  visible: boolean;
  isLiveTurn: boolean;
  isPreSelectionMode: boolean;
  biddingPhase: BiddingPhase | null;
  buttons: BiddingButtonItem[];
  /** Shown dimmed whenever `visible` is false during bidding, so the row never disappears. */
  restingButtons: BiddingButtonItem[];
}

export interface PlayingControlsState {
  visible: boolean;
  catchButton: {
    /** Visible only in Free/Qayd mode for seated human. Guided mode has no Catch entry point. */
    visible: boolean;
    enabled: boolean;
  };
  projectsButton: {
    /** Visible in Trick 1 before viewer's first card of the trick; hidden from Trick 2 onward. */
    visible: boolean;
    enabled: boolean;
  };
  sawaButton: {
    visible: boolean;
    enabled: boolean;
    /** True only when 1..4 cards and mode permits submitting Sawa. */
    canSubmitNow: boolean;
    /** Exact localized >4 cards error when clicked on lead with >4 cards. */
    blockedMessageAr: string | null;
    specialSawaSupported: boolean;
    canUseSpecialSawa: boolean;
    canAffordSpecialSawa: boolean;
  };
  manualEkka: {
    /** Free Hokm lead manual declaration (Limited mode calls it automatically, so it has no button). */
    visible: boolean;
    enabled: boolean;
    isArmed: boolean;
  };
}

export interface HandPlayabilityState {
  canPlayCardNow: boolean;
  canPreSelectCard: boolean;
  /** Dimmed card IDs (Guided mode illegal cards only, also while pre-selecting; Free mode never dims based on legality). */
  dimmedCardIds: string[];
  playableCardIds: string[];
}

export interface PanelsState {
  catchPanelOpen: boolean;
  catchButtons: CatchButtonsState;
  projectsPanelOpen: boolean;
  sawaConfirmPanelOpen: boolean;
  qaydInspectModalOpen: boolean;
}

export interface TableControlsState {
  bidding: BiddingControlsState;
  playing: PlayingControlsState;
  hand: HandPlayabilityState;
  panels: PanelsState;
}

function buildBiddingButtons(
  actions: BidActionType[],
  suits: Suit[],
  biddingPhase: BiddingPhase
): BiddingButtonItem[] {
  const buttons: BiddingButtonItem[] = [];

  for (const action of actions) {
    switch (action) {
      case 'pass':
        buttons.push({
          action: 'pass',
          labelAr: 'بس',
          testId: 'bid-btn-pass',
          voiceClip: 'pass',
          enabled: true,
        });
        break;
      case 'wala':
        buttons.push({
          action: 'wala',
          labelAr: 'ولا',
          testId: 'bid-btn-wala',
          voiceClip: 'wala',
          enabled: true,
        });
        break;
      case 'hokm':
        buttons.push({
          action: 'hokm',
          labelAr: 'حكم',
          testId: 'bid-btn-hokm',
          voiceClip: 'hokom',
          enabled: true,
        });
        break;
      case 'hokm2':
        buttons.push({
          action: 'hokm2',
          labelAr: 'حكم ثاني',
          testId: 'bid-btn-hokm2',
          voiceClip: 'hokom2',
          enabled: true,
        });
        break;
      case 'sun':
        buttons.push({
          action: 'sun',
          labelAr: 'صن',
          testId: 'bid-btn-sun',
          voiceClip: 'sun',
          enabled: true,
        });
        break;
      case 'ashkal':
        buttons.push({
          action: 'ashkal',
          labelAr: 'أشكل',
          testId: 'bid-btn-ashkal',
          voiceClip: 'ashkal',
          enabled: true,
        });
        break;
      case 'confirm_hokm':
        buttons.push({
          action: 'confirm_hokm',
          labelAr: 'تأكيد حكم',
          testId: 'bid-btn-confirm-hokm',
          voiceClip: 'hokom',
          enabled: true,
        });
        break;
      case 'to_sun':
        buttons.push({
          action: 'to_sun',
          labelAr: 'يقلب صن',
          testId: 'bid-btn-to-sun',
          voiceClip: 'turntosun',
          enabled: true,
        });
        break;
      case 'qablak':
        buttons.push({
          action: 'qablak',
          labelAr: 'قبلك',
          testId: 'bid-btn-qablak',
          voiceClip: 'beforeyou',
          enabled: true,
        });
        break;
      case 'double':
        buttons.push({
          action: 'double',
          labelAr: 'دبل',
          testId: 'bid-btn-double',
          voiceClip: 'double',
          enabled: true,
        });
        break;
      case 'hokm_open':
        buttons.push({
          action: 'hokm_open',
          labelAr: biddingPhase === 'four_open_choice' ? 'فور مفتوح' : 'دبل مفتوح',
          testId: 'bid-btn-hokm-open',
          voiceClip: 'hokomopen',
          enabled: true,
        });
        break;
      case 'hokm_close':
        buttons.push({
          action: 'hokm_close',
          labelAr: biddingPhase === 'four_open_choice' ? 'فور مقفل' : 'دبل مقفل',
          testId: 'bid-btn-hokm-close',
          voiceClip: 'hokomclose',
          enabled: true,
        });
        break;
      case 'triple':
        buttons.push({
          action: 'triple',
          labelAr: 'ثري',
          testId: 'bid-btn-triple',
          voiceClip: 'triple',
          enabled: true,
        });
        break;
      case 'four':
        buttons.push({
          action: 'four',
          labelAr: 'فور',
          testId: 'bid-btn-four',
          voiceClip: 'four',
          enabled: true,
        });
        break;
      case 'qahwa':
        buttons.push({
          action: 'qahwa',
          labelAr: 'قهوة',
          testId: 'bid-btn-qahwa',
          voiceClip: 'qahwa',
          enabled: true,
        });
        break;
      case 'kasho':
        buttons.push({
          action: 'kasho',
          labelAr: 'كاشو',
          testId: 'bid-btn-kasho',
          voiceClip: '',
          enabled: true,
        });
        break;
      case 'name_suit':
        for (const suit of suits) {
          buttons.push({
            action: 'name_suit',
            suit,
            labelAr: SUIT_NAMES_AR[suit],
            testId: `bid-suit-${suit}`,
            voiceClip: suit,
            enabled: true,
          });
        }
        break;
    }
  }

  return buttons;
}

/**
 * Validates whether a pre-selected bid (`تحديد شراء مسبق`) may safely fire when viewer's turn arrives.
 * Guarantees predetermination never fires an invalid action and never skips Qablak, Hokm confirm,
 * Hokm2 suit naming, HOKM_ASK, or any doubling ladder step
 */
export function isPlannedBidStillValid(
  match: ClientMatchView,
  planned: PlannedBidSelection | null
): boolean {
  if (!planned || !match.round) return false;
  const round = match.round;
  // Fresh R1/R2 allow any planned bid. A live Hokm question or the question to double allows a planned Pass
  // only. Qablak, confirm, suit naming and the rest of the ladder are never answered in advance.
  const passOnly = round.biddingPhase === 'hokm_ask' || round.biddingPhase === 'hokm2_double' || round.biddingPhase === 'sun_double';
  if (round.biddingPhase !== 'r1_fresh' && round.biddingPhase !== 'r2_fresh' && !passOnly) {
    return false;
  }
  if (passOnly && planned.action !== 'pass') return false;
  if (planned.biddingPhase !== round.biddingPhase) {
    return false;
  }
  const allowed = round.allowedBidding;
  if (!allowed || allowed.actions.length === 0) return false;
  // Chosen before the كاشو button could be seen: let them choose again
  if (allowed.actions.includes('kasho')) return false;
  if (!allowed.actions.includes(planned.action)) return false;
  if (planned.action === 'name_suit') {
    return Boolean(planned.suit && allowed.suits.includes(planned.suit));
  }
  return true;
}

/**
 * Single authoritative pure UI control selector (bidding + playing buttons).
 * Recomputed on every authoritative `game:state` update and after every single card play (1st/2nd/3rd/4th).
 * Zero timers, zero scattered component predicates, zero hidden-information leaks.
 */
export function computeTableControlsState(
  match: ClientMatchView,
  local?: ControlLocalState
): TableControlsState {
  const round = match.round;
  const viewer = match.viewerSeat;
  const me = match.players[viewer];
  const isSpectator = Boolean(local?.isSpectator);
  const isOffline = Boolean(local?.isOffline);
  const isAfkReplaced = Boolean(local?.isAfkReplaced);
  const trickRevealActive = Boolean(local?.trickRevealActive);
  const isHumanSeated = !isSpectator && Boolean(me && !me.isBot);
  const isFreeMode = match.settings.ruleMode === 'qayd';
  const isGuidedMode = !isFreeMode;

  const isBiddingPhase =
    round !== null &&
    round.biddingPhase !== 'settled' &&
    (match.phase === 'bidding_r1' ||
      match.phase === 'bidding_hokm_confirm' ||
      match.phase === 'bidding_r2' ||
      match.phase === 'doubling');

  // --- 1. BIDDING CONTROLS ---
  let bidding: BiddingControlsState = {
    visible: false,
    isLiveTurn: false,
    isPreSelectionMode: false,
    biddingPhase: isBiddingPhase ? round.biddingPhase : null,
    buttons: [],
    restingButtons: buildBiddingButtons(
      round?.biddingRound === 2 ? ['wala', 'hokm2', 'sun'] : ['pass', 'hokm', 'sun'],
      [],
      'r1_fresh'
    ).map((b) => ({ ...b, enabled: false })),
  };

  if (isBiddingPhase && isHumanSeated && !isAfkReplaced && round) {
    const allowed = round.allowedBidding ?? { actions: [], suits: [] };
    if (allowed.actions.length > 0) {
      bidding = {
        ...bidding,
        visible: true,
        isLiveTurn: true,
        isPreSelectionMode: false,
        biddingPhase: round.biddingPhase,
        buttons: buildBiddingButtons(allowed.actions, allowed.suits, round.biddingPhase),
      };
    } else if (local?.biddingPredetermination) {
      // Optional user preference (`تحديد شراء مسبق`): only allow pre-highlighting in fresh R1/R2
      // if the viewer has not spoken yet in that round. Never pre-select Qablak/confirm/ladder
      const isAshkalSeat =
        (viewer === round.dealerSeat || viewer === prevSeat(round.dealerSeat)) &&
        round.floorCard?.rank !== 'A';
      if (
        round.biddingPhase === 'r1_fresh' &&
        !round.bids.some((b) => b.round === 1 && b.seat === viewer)
      ) {
        const preActions: BidActionType[] = ['pass', 'hokm', 'sun'];
        if (isAshkalSeat) preActions.push('ashkal');
        bidding = {
          ...bidding,
          visible: true,
          isLiveTurn: false,
          isPreSelectionMode: true,
          biddingPhase: 'r1_fresh',
          buttons: buildBiddingButtons(preActions, [], 'r1_fresh'),
        };
      } else if (
        round.biddingPhase === 'r2_fresh' &&
        !round.bids.some((b) => b.round === 2 && b.seat === viewer)
      ) {
        const preActions: BidActionType[] = ['wala', 'hokm2', 'sun'];
        if (isAshkalSeat) preActions.push('ashkal');
        bidding = {
          ...bidding,
          visible: true,
          isLiveTurn: false,
          isPreSelectionMode: true,
          biddingPhase: 'r2_fresh',
          buttons: buildBiddingButtons(preActions, [], 'r2_fresh'),
        };
      } else if (
        (round.biddingPhase === 'hokm_ask' && round.turnSeat !== viewer && round.hokmAskQueue.includes(viewer)) ||
        ((round.biddingPhase === 'sun_double' || round.biddingPhase === 'hokm2_double') &&
          round.buyerTeam !== null &&
          teamOf(viewer) !== round.buyerTeam &&
          !round.doublePassedSeats.includes(viewer))
      ) {
        // The viewer will be asked soon: only Pass may be chosen early.
        const later: BidActionType = round.biddingPhase === 'hokm_ask' ? 'sun' : 'double';
        bidding = {
          ...bidding,
          visible: true,
          isPreSelectionMode: true,
          buttons: buildBiddingButtons(['pass', later], [], round.biddingPhase).map((b) => ({
            ...b,
            enabled: b.action === 'pass',
          })),
        };
      }
    }
  }

  // --- 2. PLAYING CONTROLS ---
  const inPlayOrSawa =
    round !== null &&
    (match.phase === 'playing' || match.phase === 'sawa_pending') &&
    isHumanSeated &&
    !isAfkReplaced;

  const isPlayingLive =
    round !== null &&
    match.phase === 'playing' &&
    !round.awaitingLastTrickFinalize &&
    isHumanSeated &&
    !isAfkReplaced;

  const myHand = round?.myHand ?? [];
  const totalPlayedCards =
    round !== null ? round.completedTricks.length * 4 + round.currentTrick.length : 0;
  const pendingSawa = round?.pendingSawa ?? null;
  const opponentPendingSawa =
    match.phase === 'sawa_pending' &&
    pendingSawa !== null &&
    teamOf(pendingSawa.seat) !== teamOf(viewer);

  // Catch button (`قيد`): Free/Qayd mode only. Guided mode hides the entry point completely.
  const catchVisible =
    inPlayOrSawa && isFreeMode && round !== null && !round.qaydResult;
  const catchEnabled =
    catchVisible &&
    ((match.phase === 'playing' && totalPlayedCards > 0) || opponentPendingSawa);

  // Projects button (`المشاريع`): Trick 1 only before viewer plays their 1st card; hidden Trick 2+.
  const viewerPlayedInTrick = Boolean(
    round?.currentTrick.some((p) => p.seat === viewer)
  );
  const projectsVisible =
    isPlayingLive &&
    round !== null &&
    round.mode !== null &&
    round.currentTrickIndex === 0 &&
    !viewerPlayedInTrick &&
    round.declaredProjects[viewer].length === 0;
  const projectsEnabled = projectsVisible;

  // Sawa (`سوا`): online seated human, leading a trick (currentTrick empty).
  // Limited mode with >4 cards: clickable to display the exact localized error message without emitting `game:sawa`
  const isLeadTurn =
    isPlayingLive &&
    !trickRevealActive &&
    round !== null &&
    round.mode !== null &&
    round.turnSeat === viewer &&
    round.currentTrick.length === 0 &&
    myHand.length > 0;

  const sawaVisible = isPlayingLive && !isOffline;
  const sawaTooManyCards = isLeadTurn && isGuidedMode && myHand.length > 4;
  const sawaCanSubmitNow =
    isLeadTurn &&
    !isOffline &&
    !sawaTooManyCards &&
    Boolean(round?.canClaimSawaNow);
  const sawaEnabled = sawaVisible && (sawaTooManyCards || sawaCanSubmitNow);
  const sawaBlockedMessageAr = sawaTooManyCards ? SAWA_MAX_CARDS_ERROR_AR : null;

  const specialSawaSupported = Boolean(local?.specialSawaSupported);
  const isFireModeActive = Boolean(local?.isFireModeActive);
  const effectiveSpecialPrice = local?.effectiveSpecialSawaPrice ?? null;
  const userAces = local?.userAces ?? 0;
  const canAffordSpecialSawa =
    specialSawaSupported &&
    effectiveSpecialPrice !== null &&
    userAces >= effectiveSpecialPrice;
  const canUseSpecialSawa =
    specialSawaSupported &&
    isFireModeActive &&
    canAffordSpecialSawa &&
    isLeadTurn &&
    !isOffline;

  // Ekka (`إكة`): Free Hokm only. Limited mode announces it automatically on the server.
  const isHokmPlaying = isPlayingLive && round?.mode === 'hokm' && myHand.length > 0;
  const manualEkkaVisible = isHokmPlaying && isFreeMode;
  const manualEkkaEnabled =
    manualEkkaVisible && isLeadTurn && Boolean(round?.canDeclareEkkaNow);

  const playing: PlayingControlsState = {
    visible: inPlayOrSawa,
    catchButton: {
      visible: catchVisible,
      enabled: catchEnabled,
    },
    projectsButton: {
      visible: projectsVisible,
      enabled: projectsEnabled,
    },
    sawaButton: {
      visible: sawaVisible,
      enabled: sawaEnabled,
      canSubmitNow: sawaCanSubmitNow,
      blockedMessageAr: sawaBlockedMessageAr,
      specialSawaSupported,
      canUseSpecialSawa,
      canAffordSpecialSawa,
    },
    manualEkka: {
      visible: manualEkkaVisible,
      enabled: manualEkkaEnabled,
      isArmed: manualEkkaEnabled && Boolean(local?.manualEkkaArmed),
    },
  };

  // --- 3. HAND PLAYABILITY ---
  const canPlayCardNow =
    isPlayingLive &&
    !trickRevealActive &&
    round !== null &&
    round.turnSeat === viewer;

  const canPreSelectCard = isPlayingLive && !canPlayCardNow;

  // Limited mode, waiting to play: once a suit is led and we hold it, the others are already illegal.
  const leadSuit = round?.currentTrick[0]?.card.suit;
  const waitingLeadSuit =
    canPreSelectCard &&
    isGuidedMode &&
    !trickRevealActive &&
    !viewerPlayedInTrick &&
    leadSuit &&
    myHand.some((c) => c.suit === leadSuit)
      ? leadSuit
      : null;

  const legalSet = new Set(round?.legalCardIds ?? []);
  const dimmedCardIds =
    canPlayCardNow && isGuidedMode
      ? myHand.filter((c) => !legalSet.has(c.id)).map((c) => c.id)
      : waitingLeadSuit
        ? myHand.filter((c) => c.suit !== waitingLeadSuit).map((c) => c.id)
        : [];

  const playableCardIds = canPlayCardNow
    ? isGuidedMode
      ? myHand.filter((c) => legalSet.has(c.id)).map((c) => c.id)
      : myHand.map((c) => c.id)
    : [];

  const hand: HandPlayabilityState = {
    canPlayCardNow,
    canPreSelectCard,
    dimmedCardIds,
    playableCardIds,
  };

  // --- 4. Panels ---
  const catchButtons = computeCatchButtonsState(match);
  const catchPanelOpen = Boolean(local?.catchPanelOpen) && catchEnabled;
  const projectsPanelOpen =
    Boolean(local?.projectsPanelOpen) && projectsEnabled && !catchPanelOpen;
  const sawaConfirmPanelOpen =
    Boolean(local?.sawaPanelOpen) &&
    sawaCanSubmitNow &&
    !catchPanelOpen &&
    !projectsPanelOpen;
  const qaydInspectModalOpen =
    (match.phase === 'qayd_review' && Boolean(round?.qaydSession)) ||
    (match.phase === 'qayd_verdict' && Boolean(round?.qaydResult));

  return {
    bidding,
    playing,
    hand,
    panels: {
      catchPanelOpen,
      catchButtons,
      projectsPanelOpen,
      sawaConfirmPanelOpen,
      qaydInspectModalOpen,
    },
  };
}
