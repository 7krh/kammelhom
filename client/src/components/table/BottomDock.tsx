import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BidActionType,
  Callout,
  ClientMatchView,
  ProjectType,
  SUIT_SYMBOLS,
  Suit,
} from '@kammelhom/engine';
import { Bot, Smile } from '../Icons';
import { soundEngine } from '../../audio/sounds';
import {
  BiddingButtonItem,
  PlannedBidSelection,
  computeTableControlsState,
  isPlannedBidStillValid,
} from '../../gameplay/controlsState';
import {
  ProjectSelectionCounts,
  getTotalSelectedProjects,
} from '../../gameplay/projectSelection';
import {
  HandSelection,
  NOTHING_SELECTED,
  SecondTap,
  decideQueuedCard,
  keepPlayable,
  tapCard,
  tapOnce,
  throwCard,
} from '../../gameplay/preClick';
import { CatchDispatchPayload } from '../../gameplay/qaydState';
import {
  dealStartMs,
  firstDealDelayMs,
  rememberCardOrigin,
  restDealDelayMs,
} from '../../animations/cardMotion';
import { HandCard } from './HandCard';
import { Leaving } from '../modals/Leaving';
import { QaydCatchTray } from '../modals/QaydModal';
import { CircularTimer, lateBy, useLastSeconds } from './CircularTimer';
import { ProjectDeclarationPanel } from './ProjectDeclarationPanel';
import { SayBubble } from './SayBubble';
import { EmotePicker, EmoteRest, QuickEmote } from '../social/EmotePicker';
import { Said } from '../social/Said';
import type { Said as SaidNow } from '../social/useSocial';
import { LANDSCAPE_DOCK_SIDE, LayoutMode } from '../../layout/stageAdapter';
import { useSettings } from '../../settings';
import { dir, t } from '../../i18n';

/** The steps from دبل to قهوة have a leather of their own. */
const DOUBLING: BidActionType[] = ['double', 'hokm_open', 'hokm_close', 'triple', 'four', 'qahwa'];

interface BottomDockProps {
  match: ClientMatchView;
  layoutMode: LayoutMode;
  /** Played already and lying on the table, but the server has not answered yet. */
  sentCardId: string | null;
  dockWidth: number;
  handWidth: number;
  dockHeight: number;
  handOverlap: number;
  handCardW: number;
  handCardH: number;
  isMyTurn: boolean;
  /** The trick on the table is mine. */
  wonTrick: boolean;
  isSpectator?: boolean;
  trickRevealActive: boolean;
  turnDeadlineAt: number | null;
  turnTotalSec: number;
  /** The computer plays for me until I say that I am back. */
  isAway: boolean;
  onReturnFromAfk: () => void;
  /** User preference: Bidding predetermination (`تحديد شراء مسبق`). */
  biddingPredetermination?: boolean;
  /** User preference: Show Sawa confirmation panel (`تأكيد السوا`). */
  sawaConfirmation?: boolean;
  onDisableSawaConfirmation?: () => void;
  /** Free Hokm one-shot manual Ekka declaration on lead. */
  manualEkkaArmed: boolean;
  onToggleManualEkka: () => void;
  /** Pure blind Trick-1 project counts (no hints). */
  selectedProjectCounts: ProjectSelectionCounts;
  onSelectProjectType: (type: ProjectType) => void;
  myCallout?: Callout;
  mySaid?: SaidNow;
  onCut: (cutIndex: number) => void;
  onBid: (action: BidActionType, suit?: Suit) => void;
  onPlayCard: (cardId: string) => void;
  onClaimStandardSawa: () => void;
  onToggleCatchPanel: () => void;
  onCatchAction: (payload: CatchDispatchPayload) => void;
  catchPanelOpen: boolean;
  onCloseCatchPanel: () => void;
  onSendEmote: (id: string) => void;
  onNotify: (msg: string) => void;
}

const playButtonClass = (enabled: boolean, activeClass = 'btn-sand') =>
  `flex-1 rounded-2xl font-bold flex items-center justify-center whitespace-nowrap ${
    enabled ? `${activeClass} cursor-pointer` : 'btn-night'
  }`;

/**
 * Bottom Player Dock driven by ONE pure selector (`computeTableControlsState`).
 * - Recomputes on every authoritative state update & every card play (no local visibility timers).
 * - The button row never disappears: buttons that cannot be used right now are dimmed.
 * - Bidding predetermination is gated by user preference & never bypasses Qablak/confirm/ladder.
 * - Sawa >4 cards displays the exact localized error and never emits `game:sawa`.
 */
export const BottomDock: React.FC<BottomDockProps> = ({
  match,
  layoutMode,
  sentCardId,
  dockWidth,
  handWidth,
  dockHeight,
  handOverlap,
  handCardW,
  handCardH,
  isMyTurn,
  wonTrick,
  isSpectator = false,
  trickRevealActive,
  turnDeadlineAt,
  turnTotalSec,
  isAway,
  onReturnFromAfk,
  biddingPredetermination = false,
  sawaConfirmation = true,
  onDisableSawaConfirmation,
  manualEkkaArmed,
  onToggleManualEkka,
  selectedProjectCounts,
  onSelectProjectType,
  myCallout,
  mySaid,
  onCut,
  onBid,
  onPlayCard,
  onClaimStandardSawa,
  onToggleCatchPanel,
  onCatchAction,
  catchPanelOpen,
  onCloseCatchPanel,
  onSendEmote,
  onNotify,
}) => {
  const [cutVal, setCutVal] = useState(16);
  const [showEmotes, setShowEmotes] = useState(false);
  const [projectsPanelOpen, setProjectsPanelOpen] = useState(false);
  const [sawaPanelOpen, setSawaPanelOpen] = useState(false);
  const [dontConfirmSawaAgain, setDontConfirmSawaAgain] = useState(false);
  const [plannedBid, setPlannedBid] = useState<PlannedBidSelection | null>(null);
  const [picked, setPicked] = useState<HandSelection>(NOTHING_SELECTED);
  /** Order in which each hand card arrived this deal (drives the deal stagger). */
  const dealOrderRef = useRef<{ deal: string; order: Map<string, number> }>({
    deal: '',
    order: new Map(),
  });
  // Latest callbacks, so pending auto-play timers are not restarted by parent re-renders.
  const actionsRef = useRef({ onBid, onPlayCard, onNotify });
  actionsRef.current = { onBid, onPlayCard, onNotify };
  const closeCatchRef = useRef(onCloseCatchPanel);
  closeCatchRef.current = onCloseCatchPanel;

  const round = match.round;
  const viewer = match.viewerSeat;
  const me = match.players[viewer];
  const isDealer = round?.dealerSeat === viewer;
  const isAfkReplaced = isAway;
  const isFreeMode = match.settings.ruleMode === 'qayd';
  const myHand = round?.myHand ?? [];
  const floorCard = round?.floorCard ?? null;

  // Single pure selector — all bidding, playing, hand, and panel states derived here
  const controls = computeTableControlsState(match, {
    isSpectator,
    isAfkReplaced,
    trickRevealActive,
    biddingPredetermination,
    sawaConfirmation,
    manualEkkaArmed,
    catchPanelOpen,
    projectsPanelOpen,
    sawaPanelOpen,
  });

  const dimmedSet = new Set(controls.hand.dimmedCardIds);
  const canTouchHand = controls.hand.canPlayCardNow || controls.hand.canPreSelectCard;
  // Also lowers a card once it cannot be played or has left the hand
  const selection = keepPlayable(
    picked,
    canTouchHand ? myHand.filter((c) => !dimmedSet.has(c.id)).map((c) => c.id) : []
  );
  if (selection !== picked) setPicked(selection);
  const queuedCard = selection.queued;

  const totalSelectedProjects = getTotalSelectedProjects(selectedProjectCounts);

  // Reset round-scoped local UI state on new round / room
  useEffect(() => {
    setProjectsPanelOpen(false);
    setSawaPanelOpen(false);
    setPlannedBid(null);
    setPicked(NOTHING_SELECTED);
  }, [round?.dealNumber, match.roomId]);

  // Close transient local trays whenever authoritative selector forbids them
  useEffect(() => {
    if (!controls.playing.projectsButton.enabled && projectsPanelOpen) {
      setProjectsPanelOpen(false);
    }
  }, [controls.playing.projectsButton.enabled, projectsPanelOpen]);

  useEffect(() => {
    if (!controls.playing.sawaButton.canSubmitNow && sawaPanelOpen) {
      setSawaPanelOpen(false);
    }
  }, [controls.playing.sawaButton.canSubmitNow, sawaPanelOpen]);

  useEffect(() => {
    if (catchPanelOpen) {
      setProjectsPanelOpen(false);
      setSawaPanelOpen(false);
    }
  }, [catchPanelOpen]);

  // A tap anywhere else lowers a raised card; a queued one stays queued
  useEffect(() => {
    if (!selection.liftedId) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.('[data-hand-slot]')) {
        setPicked((sel) => ({ ...sel, liftedId: null }));
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [selection.liftedId]);

  // A tap anywhere else closes the emotes
  useEffect(() => {
    if (!showEmotes) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.('[data-emotes]')) setShowEmotes(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [showEmotes]);

  // Escape closes whichever tray is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowEmotes(false);
      setProjectsPanelOpen(false);
      setSawaPanelOpen(false);
      closeCatchRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Discard stale planned bid whenever sub-state changes or predetermination is disabled
  useEffect(() => {
    if (!biddingPredetermination) {
      setPlannedBid(null);
      return;
    }
    if (!plannedBid || !round) return;
    if (round.biddingPhase !== plannedBid.biddingPhase) {
      setPlannedBid(null);
      const callsItself = match.phase === 'bidding_r1' && round.turnSeat === viewer && round.allowedBidding.actions.length === 0;
      if (round.biddingPhase !== 'settled' && !callsItself) {
        actionsRef.current.onNotify(t('تغيّر الشراء قبل دورك، اختر من جديد'));
      }
    }
  }, [biddingPredetermination, plannedBid, round?.biddingPhase]);

  // Auto-fire planned bid only when viewer's live turn arrives and `isPlannedBidStillValid` passes
  useEffect(() => {
    if (!biddingPredetermination || !plannedBid || !controls.bidding.isLiveTurn) return;
    if (!isPlannedBidStillValid(match, plannedBid)) {
      setPlannedBid(null);
      actionsRef.current.onNotify(t('اختيارك المسبق ما عاد متاح، اختر من جديد'));
      return;
    }
    const toFire = plannedBid;
    const timer = window.setTimeout(() => {
      setPlannedBid(null);
      actionsRef.current.onBid(toFire.action, toFire.suit);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [biddingPredetermination, plannedBid, controls.bidding.isLiveTurn, match]);

  // Auto-fire or discard pre-selected play card when viewer's live play turn arrives
  useEffect(() => {
    if (!queuedCard) return;
    const decision = isAfkReplaced ? 'cancel' : decideQueuedCard(match, controls.hand, queuedCard);
    if (decision === 'wait') return;
    if (decision !== 'play') {
      setPicked((sel) => ({ ...sel, queued: null }));
      if (decision === 'blocked') {
        actionsRef.current.onNotify(t('الورقة اللي اخترتها ما تمشي على هذا اللون، اختر غيرها'));
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setPicked(NOTHING_SELECTED);
      sendCard(queuedCard.cardId);
    }, 90);
    return () => window.clearTimeout(timer);
    // `match` covers every hand, turn and trick change; `controls` is derived from it.
  }, [queuedCard, match, isAfkReplaced, trickRevealActive]);

  // Viewer's own "What is Bought" pill
  const iAmBuyer = round?.buyerSeat === viewer && round.mode !== null;
  const iAmTentativeHokm =
    !iAmBuyer &&
    round?.hokmBidderSeat === viewer &&
    round.biddingPhase !== 'settled';
  const myContractSuit =
    round?.trumpSuit ??
    (iAmTentativeHokm && !round?.hokm2Pending ? round?.floorCard?.suit ?? null : null);
  const myContractIsRed = myContractSuit === 'hearts' || myContractSuit === 'diamonds';

  // Distance between neighbouring cards: a wide fan that never passes the room it has.
  const cardStep = (count: number) =>
    Math.min(
      handCardW * (count > 4 ? 0.63 : 0.7),
      (handWidth - 20 - handCardW) / Math.max(1, count - 1)
    );
  // The fan closes as the card leaves, not when the server answers
  const fan = myHand.filter((c) => c.id !== sentCardId);

  const isPhone = layoutMode === 'phone';
  /** The dock is two corners, me on the left and the actions on the right, with the hand between. */
  const isLandscape = layoutMode === 'landscape';
  const isFreeHokm = isFreeMode && round?.mode === 'hokm';
  // Once play starts the playing row stays until the next deal; before that, the bidding row does.
  const inPlayStage =
    round !== null &&
    ['playing', 'sawa_pending', 'qayd_review', 'qayd_verdict', 'round_over', 'match_over'].includes(
      match.phase
    );
  const bidButtons = controls.bidding.visible
    ? controls.bidding.buttons
    : controls.bidding.restingButtons;
  const avatarSize = isPhone ? 136 : 108;
  /** Trays slide up from behind the dock, as wide as it is. Held sideways they lie over the hand, between its two halves. */
  const shelfPlace: React.CSSProperties = isLandscape
    ? { bottom: 0, left: LANDSCAPE_DOCK_SIDE, right: LANDSCAPE_DOCK_SIDE }
    : { bottom: dockHeight - 34, left: 0, right: 0, paddingBottom: isPhone ? 60 : 48 };
  const tapPlays = useSettings().cardTaps === 1;
  const lastSeconds = useLastSeconds(turnDeadlineAt);
  const late = useMemo(() => lateBy(turnDeadlineAt), [turnDeadlineAt, lastSeconds]);
  const surface = `dock-surface ${isMyTurn ? 'dock-turn' : ''} ${isMyTurn && lastSeconds ? 'dock-hurry' : ''}`;
  /** Never under 44 real pixels: on a small phone the row grows into the bare leather below it. */
  const rowHeight = isPhone ? `clamp(116px, 44px * var(--px), 146px)` : 98;
  const bidFontSize = [0, 46, 46, 46, 37, 30][Math.min(5, bidButtons.length)] - (isPhone ? 0 : 4);
  const playFontSize = (isFreeHokm ? 35 : 40) - (isPhone ? 0 : 4);
  // The number behind المشاريع. Where the button is narrow, the word gets smaller to make room for it
  const projectsCount = controls.playing.projectsButton.enabled && totalSelectedProjects > 0 ? ` ${totalSelectedProjects}` : '';

  const dealKey = `${match.roomId}-${round?.dealNumber ?? 0}`;
  if (dealOrderRef.current.deal !== dealKey) {
    dealOrderRef.current = { deal: dealKey, order: new Map() };
  }
  for (const c of myHand) {
    const { order } = dealOrderRef.current;
    if (!order.has(c.id)) order.set(c.id, order.size);
  }
  // Sorted for the new contract: cards that now stand before one they stood behind go over the others
  const lastHand = useRef(myHand);
  const hops = myHand.filter((card, i) => {
    const was = lastHand.current.findIndex((c) => c.id === card.id);
    return was > 0 && myHand.slice(i + 1).some((c) => lastHand.current.slice(0, was).some((o) => o.id === c.id));
  });
  useEffect(() => { lastHand.current = myHand; }, [myHand]);
  // Deal order around the table starts at the dealer's right.
  const mySeatOrder = round ? (viewer - round.dealerSeat + 3) % 4 : 0;
  const dealDelayFor = (cardId: string) => {
    const n = dealOrderRef.current.order.get(cardId) ?? 0;
    if (n >= 5 && cardId === floorCard?.id) return 0; // it lay open on the table already
    return n < 5 ? dealStartMs(round?.dealNumber ?? 0) + firstDealDelayMs(n, mySeatOrder) : restDealDelayMs(n - 5, mySeatOrder);
  };

  const handleBiddingButtonClick = (btn: BiddingButtonItem) => {
    if (controls.bidding.isLiveTurn) {
      setPlannedBid(null);
      onBid(btn.action, btn.suit);
      return;
    }
    if (
      controls.bidding.isPreSelectionMode &&
      (controls.bidding.biddingPhase === 'r1_fresh' ||
        controls.bidding.biddingPhase === 'r2_fresh' ||
        controls.bidding.biddingPhase === 'hokm_ask' ||
        controls.bidding.biddingPhase === 'hokm2_double' ||
        controls.bidding.biddingPhase === 'sun_double')
    ) {
      const targetPhase = controls.bidding.biddingPhase;
      setPlannedBid((prev) =>
        prev &&
        prev.biddingPhase === targetPhase &&
        prev.action === btn.action &&
        prev.suit === btn.suit
          ? null
          : { biddingPhase: targetPhase, action: btn.action, suit: btn.suit }
      );
    }
  };

  const sendCard = (cardId: string) => {
    rememberCardOrigin(cardId);
    actionsRef.current.onPlayCard(cardId);
  };

  /** Returns true if the card went to the table. */
  const handleCard = (cardId: string, act: typeof tapCard): boolean => {
    if (isAfkReplaced || !round || match.phase !== 'playing' || round.awaitingLastTrickFinalize) {
      return false;
    }
    if (cardId === sentCardId || dimmedSet.has(cardId)) return false;
    // While a card waits for the server's answer, whose turn it is is not known
    const secondTap: SecondTap = sentCardId
      ? 'none'
      : controls.hand.playableCardIds.includes(cardId)
        ? 'play'
        : controls.hand.canPreSelectCard
          ? 'queue'
          : 'none';
    const card = {
      cardId,
      trickIndex: round.currentTrickIndex,
      hadLeadCard: round.currentTrick.length > 0 && !trickRevealActive,
    };
    const { next, play } = act(selection, card, secondTap);
    setPicked(next);
    if (play) sendCard(cardId);
    else if (next !== selection) soundEngine.playCardSelect();
    return play;
  };

  const handleSawaButtonClick = () => {
    const sb = controls.playing.sawaButton;
    if (!sb.enabled) return;

    // Rule: clicking Sawa with >4 cards shows localized error and never emits `game:sawa`
    if (sb.blockedMessageAr) {
      onNotify(t(sb.blockedMessageAr));
      return;
    }

    if (!sb.canSubmitNow) return;
    onCloseCatchPanel();
    setProjectsPanelOpen(false);
    setPicked(NOTHING_SELECTED);

    if (sawaConfirmation) {
      setSawaPanelOpen((v) => !v);
    } else {
      onClaimStandardSawa();
    }
  };

  const handleConfirmSawa = () => {
    setSawaPanelOpen(false);
    if (dontConfirmSawaAgain) {
      onDisableSawaConfirmation?.();
      setDontConfirmSawaAgain(false);
    }
    onClaimStandardSawa();
  };

  return (
    <div
      dir={dir()}
      className="relative flex flex-col items-center select-none w-full"
      style={{ width: `${dockWidth}px` }}
    >
      {/* Player Hand Fan (stable keys — never remounted on turns) */}
      {myHand.length > 0 && round?.pendingSawa?.seat !== viewer && round?.kashoSeat !== viewer && (
        <div
          dir="ltr"
          data-testid="player-hand"
          className={`hand-fan relative z-10 w-full ${controls.hand.canPlayCardNow ? 'hand-fan-turn' : ''}`}
          style={{ height: handCardH, marginBottom: -handOverlap }}
        >
          {myHand.map((card, idx) => {
            const guidedBlocked = dimmedSet.has(card.id);
            const isSent = card.id === sentCardId;
            const row = isSent ? myHand : fan;
            const offset = row.indexOf(card) - (row.length - 1) / 2;
            const rot = offset * 1.6;
            const ty = offset * offset * (isPhone ? 4 : 2.6);

            return (
              <HandCard
                key={`${round?.dealNumber ?? 0}-${card.id}`}
                card={card}
                x={offset * cardStep(row.length)}
                y={ty}
                rot={rot}
                zIndex={idx + 1}
                width={handCardW}
                height={handCardH}
                dealDelayMs={dealDelayFor(card.id)}
                hop={hops.indexOf(card)}
                canClick={canTouchHand && !guidedBlocked}
                dimmed={guidedBlocked}
                state={
                  queuedCard?.cardId === card.id
                    ? 'queued'
                    : selection.liftedId === card.id
                      ? 'raised'
                      : 'none'
                }
                sent={isSent}
                onTap={() => handleCard(card.id, tapPlays ? tapOnce : tapCard)}
                tapPlays={tapPlays}
                onThrow={() => handleCard(card.id, throwCard)}
              />
            );
          })}
        </div>
      )}

      {/* Trays: Qayd, projects, Sawa */}
      <Leaving>{controls.panels.catchPanelOpen && (
        <div className="shelf animate-shelf" style={shelfPlace}>
          <QaydCatchTray
            match={match}
            open={controls.panels.catchPanelOpen}
            onCatchAction={onCatchAction}
          />
        </div>
      )}</Leaving>

      <Leaving>{controls.panels.projectsPanelOpen && round?.mode && (
        <div className="shelf animate-shelf" style={shelfPlace}>
          <ProjectDeclarationPanel
            mode={round.mode}
            selectedCounts={selectedProjectCounts}
            onSelectType={onSelectProjectType}
          />
        </div>
      )}</Leaving>

      <Leaving>{controls.panels.sawaConfirmPanelOpen && (
        <div
          dir={dir()}
          data-testid="sawa-confirm-panel"
          // The clock stands higher than the dock: the last line stays above it
          style={isLandscape ? shelfPlace : { ...shelfPlace, paddingBottom: isPhone ? 116 : 84 }}
          className="shelf animate-shelf flex-col! gap-3 select-none"
        >
          <p className="px-6 text-[30px] leading-snug font-bold text-center">
            {t('اضغط تأكيد السوا لإتمام السوا بالأوراق الحالية. بإمكانك التراجع بالضغط على إلغاء.')}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              data-testid="btn-sawa-confirm"
              onClick={handleConfirmSawa}
              className="btn-go flex-1 h-[114px] rounded-2xl text-[34px] font-bold cursor-pointer"
            >
              {t('تأكيد السوا')}
            </button>
            <button
              type="button"
              data-testid="btn-sawa-cancel"
              onClick={() => setSawaPanelOpen(false)}
              className="btn-sand px-10 h-[114px] rounded-2xl text-[34px] font-bold cursor-pointer"
            >
              {t('إلغاء')}
            </button>
          </div>
          <label className="flex items-center justify-center gap-4 h-[84px] text-[30px] font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={dontConfirmSawaAgain}
              onChange={(e) => setDontConfirmSawaAgain(e.target.checked)}
              className="w-11 h-11 accent-[#eab43c]"
            />
            <span>{t('لا تكرر هذا التأكيد')}</span>
          </label>
        </div>
      )}</Leaving>

      {/* Control dock */}
      <div
        className={
          isLandscape
            ? 'pointer-events-none absolute bottom-0 z-20 w-full *:pointer-events-auto'
            : `${surface} relative z-20 w-full rounded-t-[34px] px-5 pt-3`
        }
        style={{ height: dockHeight, '--late': late } as React.CSSProperties}
      >
        {!isLandscape && <i aria-hidden="true" className="rail-light"><i /></i>}
        {/* Top Strip of Userbox */}
        <div
          className={
            isLandscape
              ? `dock-me ${surface} absolute bottom-0 left-0 flex flex-col items-center gap-2 border-r-5 border-[var(--line)] rounded-tr-[34px] px-4 pb-5`
              : 'dock-me grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-2'
          }
          style={
            isLandscape
              ? { height: dockHeight, width: LANDSCAPE_DOCK_SIDE }
              : { height: isPhone ? 62 : 66, marginBottom: isPhone ? 14 : 8 }
          }
        >
          <div className="flex items-center gap-2.5 min-w-0 land:max-w-full">
            {isSpectator && (
              <span data-testid="spectator-tag" className="shrink-0 rounded-xl border-4 border-[var(--line)] bg-[#e3d0a6] px-3 text-[27px] font-bold text-[var(--night-700)]">
                {t('مشاهد')}
              </span>
            )}
            {isDealer && (
              <span data-mark="dealer" className="mark relative mark-mine shrink-0 text-[27px] land:absolute land:left-4 land:top-4">
                {t('الموزع')}
              </span>
            )}
            <span dir="auto" data-turn={isMyTurn} className="seat-plate rounded-xl px-4 text-[max(31px,11px*var(--px))] leading-[48px] font-bold truncate">
              {me.name}
            </span>
            {(iAmBuyer || iAmTentativeHokm) && round && (
              <span
                data-testid="my-contract-pill"
                data-mark={round.mode === 'hokm' || (iAmTentativeHokm && myContractSuit) ? 'hokm' : 'sun'}
                data-doubled={(iAmBuyer && Boolean(myContractSuit) && round.doubleLevel !== 1) || undefined}
                data-long={iAmBuyer && round.mode === 'hokm' && round.doubleLevel === 'gahwa'}
                className="mark relative mark-mine shrink-0 text-[27px] land:absolute land:right-4 land:top-4"
              >
                <span>
                  {iAmTentativeHokm
                    ? round.hokm2Pending
                      ? t('حكم ثاني')
                      : t('حكم')
                    : round.ashkalUsed
                      ? t('أشكل')
                      : round.mode === 'sun'
                        ? t('صن')
                        : t('حكم')}
                </span>
                {myContractSuit && (round.mode === 'hokm' || iAmTentativeHokm) && (
                  <span
                    className={`mark-suit ${myContractIsRed ? 'text-red-600' : ''}`}
                  >
                    {SUIT_SYMBOLS[myContractSuit]}
                  </span>
                )}
                {iAmBuyer && round.doubleLevel !== 1 && (
                  <span className="mark-double">
                    {round.doubleLevel === 'gahwa' ? t('قهوة') : `×${round.doubleLevel}`}
                  </span>
                )}
              </span>
            )}
          </div>

          {/* The player's avatar, with the countdown over it during their turn */}
          <div className="relative shrink-0 z-30 land:-order-1" style={{ marginTop: isPhone ? -76 : -44 }}>
            <div className={wonTrick ? 'seat-nod' : ''}>
            <div
              className={[
                'seat-face relative rounded-full border-5 border-[var(--line)] team-us overflow-hidden flex items-center justify-center transition-transform duration-200',
                isMyTurn ? 'scale-108' : '',
              ].join(' ')}
              style={{ width: avatarSize, height: avatarSize }}
            >
              {me.avatarUrl ? (
                <img src={me.avatarUrl} alt={me.name} className="w-full h-full object-cover" />
              ) : (
                <span className="text-[50px] font-bold">{me.name.slice(0, 1)}</span>
              )}
              <span className="face-ring" aria-hidden="true" />
              {isMyTurn && turnTotalSec > 0 && (
                <CircularTimer
                  deadlineAt={turnDeadlineAt}
                  totalSec={turnTotalSec}
                  size={avatarSize - 10}
                />
              )}
            </div>
            </div>
            {isAway && <span className="pip-away" role="img" aria-label={t('الكمبيوتر يلعب عنك')}><Bot size={36} strokeWidth={2.6} /></span>}
            <Said said={mySaid} call={myCallout} place="me" />
          </div>

          <div className="relative land:static flex items-center gap-3 min-w-0 land:w-full land:flex-1">
            <Said said={mySaid} call={myCallout} place="my-words" />
            <Leaving>{myCallout && (
              <div key={myCallout.id} className="min-w-0 land:absolute land:bottom-full land:left-4 land:mb-14">
                <SayBubble
                  callout={myCallout}
                  from="me"
                  className={`whitespace-nowrap leading-[40px] ${myCallout.text.length > 14 ? 'text-[25px]' : 'text-[32px]'}`}
                />
              </div>
            )}</Leaving>
            {!isSpectator && (
              <QuickEmote
                onSend={onSendEmote}
                className="btn-sand relative after:absolute after:-inset-x-4 after:-top-10 after:-bottom-3 ms-auto w-[108px] h-[64px] land:w-full land:h-full rounded-xl flex items-center justify-center cursor-pointer shrink-0"
              />
            )}
          </div>
        </div>

        {/* Authoritative Controls Row */}
        <div
          className={
            isLandscape
              ? `dock-actions ${surface} absolute bottom-0 right-0 flex items-center justify-center border-l-5 border-[var(--line)] rounded-tl-[34px] px-3.5 pt-5 pb-5`
              : 'dock-actions w-full flex items-center justify-center'
          }
          style={
            isLandscape
              ? { height: dockHeight, width: LANDSCAPE_DOCK_SIDE }
              : { height: rowHeight }
          }
        >
          {isSpectator ? (
            <div data-testid="spectator-note" className="text-center text-[30px] font-bold text-[var(--night-ink)]">
              {t('أنت مشاهد')}
            </div>
          ) : isAfkReplaced ? (
            <div
              data-testid="afk-dock-banner"
              className="w-full flex land:flex-col items-center justify-between gap-4 ps-3 land:p-0 land:text-center"
            >
              <span className="text-[30px] leading-tight font-bold text-[var(--night-ink)]">
                {t('الكمبيوتر يلعب عنك')}
              </span>
              <button
                type="button"
                onClick={onReturnFromAfk}
                className="btn-go relative after:absolute after:inset-x-0 after:-inset-y-2 px-8 py-4 rounded-2xl font-bold text-[32px] cursor-pointer shrink-0"
              >
                {t('العودة للعب')}
              </button>
            </div>
          ) : match.phase === 'cutting' && round && isMyTurn ? (
            <div className="w-full flex land:flex-col items-center justify-center gap-5 land:gap-3 px-4 land:px-0">
              <input
                type="range"
                min={6}
                max={26}
                value={cutVal}
                onChange={(e) => setCutVal(Number(e.target.value))}
                className="cut-slider flex-1 land:w-full land:flex-none cursor-pointer"
              />
              <button
                type="button"
                onClick={() => onCut(cutVal)}
                className="btn-sand px-10 py-4 land:h-[100px] land:w-full rounded-2xl font-bold text-[30px] cursor-pointer"
              >
                {t('قص الورق (')}{cutVal})
              </button>
            </div>
          ) : !inPlayStage ? (
            /* Bidding row: live, choose-early, or dimmed while others speak. It never disappears. */
            <div
              data-testid="bidding-controls"
              data-bidding-phase={controls.bidding.biddingPhase ?? ''}
              data-live={controls.bidding.isLiveTurn ? 'true' : 'false'}
              data-preselect={controls.bidding.isPreSelectionMode ? 'true' : 'false'}
              className={`w-full h-full ${isLandscape ? 'land-actions' : 'flex items-stretch justify-center'}`}
              style={{ gap: isLandscape ? 14 : bidButtons.length > 3 ? 12 : 24, fontSize: isLandscape ? (bidButtons.length > 4 ? 26 : 32) : bidFontSize }}
            >
              {bidButtons.map((btn, btnIdx) => {
                const isArmed =
                  controls.bidding.isPreSelectionMode &&
                  plannedBid?.action === btn.action &&
                  plannedBid?.suit === btn.suit;
                const displaySuit =
                  btn.suit ??
                  ((btn.action === 'hokm' || btn.action === 'confirm_hokm')
                    ? floorCard?.suit
                    : undefined);
                const isRedSuit =
                  displaySuit === 'hearts' || displaySuit === 'diamonds';
                const btnClass = !btn.enabled
                  ? 'btn-night'
                  : isArmed
                    ? 'btn-gold'
                    : btn.action === 'pass' || btn.action === 'wala'
                      ? 'btn-night'
                      : DOUBLING.includes(btn.action)
                        ? 'btn-red'
                        : 'btn-sand';

                return (
                  <button
                    key={`${btn.action}-${btn.suit ?? ''}`}
                    type="button"
                    data-testid={btn.testId}
                    aria-pressed={isArmed}
                    disabled={!btn.enabled}
                    onClick={() => handleBiddingButtonClick(btn)}
                    style={{ animationDelay: `${btnIdx * 45}ms` }}
                    className={[
                      btnClass,
                      'animate-btn-in flex-1 px-2 rounded-2xl font-bold cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap land:whitespace-normal land:leading-tight',
                    ].join(' ')}
                  >
                    <span className={bidButtons.length > 3 && t(btn.labelAr).length > 9 ? 'text-[0.8em]' : ''}>{t(btn.labelAr)}</span>
                    {displaySuit && (
                      <span
                        data-suit={displaySuit}
                        className={
                          `suit-chip leading-none ${isRedSuit ? 'text-red-600' : ''}`
                        }
                      >
                        {SUIT_SYMBOLS[displaySuit]}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            /* Playing row: the same buttons for the whole round, dimmed whenever they cannot be used. */
            <div
              data-testid="playing-buttons"
              className={`play-row w-full h-full relative ${isLandscape ? 'land-actions gap-3.5' : 'flex items-stretch justify-between gap-4'}`}
              style={{ fontSize: isLandscape ? 32 : playFontSize }}
            >
              <Leaving>{showEmotes && (
                <div
                  data-emotes
                  style={{ marginBottom: isLandscape ? 28 : isPhone ? 154 : 116, fontSize: isPhone ? 43 : isLandscape ? 34 : 28 }}
                  className="tray animate-pop-in absolute bottom-full end-0 land:right-0 land:left-auto w-[22.6em] land:w-[41em] z-50"
                >
                  <EmotePicker
                    onSend={(id) => {
                      onSendEmote(id);
                      setShowEmotes(false);
                    }}
                  />
                </div>
              )}</Leaving>

              {/* >4 cards: shows the exact error and does not emit `game:sawa` */}
              <button
                type="button"
                data-testid="btn-sawa"
                disabled={!controls.playing.sawaButton.enabled}
                onClick={handleSawaButtonClick}
                className={playButtonClass(controls.playing.sawaButton.enabled)}
              >
                <span>{t('سوا')}</span>
              </button>

              {/* Usable in Trick 1 only, before the viewer's first card */}
              <button
                type="button"
                data-testid="btn-projects-toggle"
                aria-pressed={controls.panels.projectsPanelOpen}
                disabled={!controls.playing.projectsButton.enabled}
                onClick={() => {
                  onCloseCatchPanel();
                  setSawaPanelOpen(false);
                  setProjectsPanelOpen((v) => !v);
                }}
                className={playButtonClass(
                  controls.playing.projectsButton.enabled,
                  totalSelectedProjects > 0 ? 'btn-gold' : undefined
                )}
                style={projectsCount && (isLandscape || (isPhone && isFreeHokm)) ? { fontSize: `max(${isLandscape ? 26 : 32}px, 11px * var(--px))` } : undefined}
              >
                <span>
                  {t('المشاريع')}
                  {projectsCount}
                </span>
              </button>

              {/* Free Hokm only, usable on lead; Limited mode calls Ekka by itself */}
              {isFreeHokm && (
                <button
                  type="button"
                  data-testid="btn-manual-ekka"
                  aria-pressed={controls.playing.manualEkka.isArmed}
                  disabled={!controls.playing.manualEkka.enabled}
                  onClick={onToggleManualEkka}
                  className={playButtonClass(
                    controls.playing.manualEkka.enabled,
                    controls.playing.manualEkka.isArmed ? 'btn-gold' : undefined
                  )}
                >
                  <span>{t('إكة')}</span>
                </button>
              )}

              {/* Free mode only; Limited mode has no Catch entry point */}
              {isFreeMode && (
                <button
                  type="button"
                  data-testid="btn-qayd"
                  aria-pressed={controls.panels.catchPanelOpen}
                  disabled={!controls.playing.catchButton.enabled}
                  onClick={onToggleCatchPanel}
                  className={playButtonClass(
                    controls.playing.catchButton.enabled,
                    controls.panels.catchPanelOpen ? 'btn-gold' : 'btn-sand btn-wine'
                  )}
                >
                  <span>{t('قيد')}</span>
                </button>
              )}

              {/* 5. Emotes Circle */}
              <button
                type="button"
                data-emotes
                data-testid="btn-emotes"
                aria-expanded={showEmotes}
                onClick={() => setShowEmotes((v) => !v)}
                className={`btn-sand relative flex flex-col items-center justify-center cursor-pointer ${isLandscape ? 'rounded-2xl' : 'btn-round aspect-square h-full rounded-full shrink-0'}`}
                title={t('تعابير')}
              >
                <Smile className="w-10 h-10" />
                <span className={`${isPhone ? 'text-[max(24px,11px*var(--px))] rtl:text-[max(29px,11px*var(--px))]' : 'text-[24px] rtl:text-[29px]'} font-bold leading-[24px] mt-1`}>
                  {t('تعابير')}
                </span>
                <EmoteRest />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
