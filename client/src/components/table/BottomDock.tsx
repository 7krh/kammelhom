import React, { useEffect, useRef, useState } from 'react';
import {
  BidActionType,
  Callout,
  ClientMatchView,
  HYPE_EMOTE,
  ProjectType,
  QUICK_EMOTES,
  SUIT_SYMBOLS,
  Suit,
} from '@kammelhom/engine';
import { Flame, Smile } from 'lucide-react';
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
import { QueuedCard, decideQueuedCard } from '../../gameplay/preClick';
import { CatchDispatchPayload } from '../../gameplay/qaydState';
import {
  dealStartMs,
  firstDealDelayMs,
  rememberCardOrigin,
  restDealDelayMs,
} from '../../animations/cardMotion';
import { HandCard } from './HandCard';
import { QaydCatchTray } from '../modals/QaydModal';
import { CircularTimer } from './CircularTimer';
import { ProjectDeclarationPanel } from './ProjectDeclarationPanel';
import { dir, t } from '../../i18n';

interface BottomDockProps {
  match: ClientMatchView;
  layoutMode: 'phone' | 'tablet';
  dockWidth: number;
  dockHeight: number;
  handOverlap: number;
  handCardW: number;
  handCardH: number;
  isMyTurn: boolean;
  isSpectator?: boolean;
  trickRevealActive: boolean;
  turnDeadlineAt: number | null;
  turnTotalSec: number;
  afkUntil: number | null;
  onReturnFromAfk: () => void;
  /** User preference: Bidding predetermination (`تحديد شراء مسبق`). */
  biddingPredetermination?: boolean;
  /** User preference: Show Sawa confirmation panel (`تأكيد السوا`). */
  sawaConfirmation?: boolean;
  onDisableSawaConfirmation?: () => void;
  /** Free Hokm one-shot manual Ekka declaration on lead. */
  manualEkkaArmed: boolean;
  onToggleManualEkka: () => void;
  /** Pure blind Trick-1 project counts (ZERO hints!). */
  selectedProjectCounts: ProjectSelectionCounts;
  onSelectProjectType: (type: ProjectType) => void;
  myCallout?: Callout;
  onCut: (cutIndex: number) => void;
  onBid: (action: BidActionType, suit?: Suit) => void;
  onPlayCard: (cardId: string) => void;
  onClaimStandardSawa: () => void;
  onToggleCatchPanel: () => void;
  onCatchAction: (payload: CatchDispatchPayload) => void;
  catchPanelOpen: boolean;
  onCloseCatchPanel: () => void;
  onSendEmote: (text: string) => void;
  onNotify: (msg: string) => void;
}

const playButtonClass = (enabled: boolean, activeClass = 'btn-sand') =>
  `flex-1 rounded-2xl font-bold flex items-center justify-center whitespace-nowrap ${
    enabled ? `${activeClass} cursor-pointer` : 'btn-night'
  }`;

/**
 * Bottom Player Dock driven by ONE pure selector (`computeTableControlsState`).
 * - Recomputes on every authoritative state update & every card play (no local visibility timers!).
 * - The button row never disappears: buttons that cannot be used right now are dimmed.
 * - Bidding predetermination is strictly gated by user preference & never bypasses Qablak/confirm/ladder.
 * - Sawa >4 cards displays the exact localized error and never emits `game:sawa`.
 */
export const BottomDock: React.FC<BottomDockProps> = ({
  match,
  layoutMode,
  dockWidth,
  dockHeight,
  handOverlap,
  handCardW,
  handCardH,
  isMyTurn,
  isSpectator = false,
  trickRevealActive,
  turnDeadlineAt,
  turnTotalSec,
  afkUntil,
  onReturnFromAfk,
  biddingPredetermination = false,
  sawaConfirmation = true,
  onDisableSawaConfirmation,
  manualEkkaArmed,
  onToggleManualEkka,
  selectedProjectCounts,
  onSelectProjectType,
  myCallout,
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
  const [queuedCard, setQueuedCard] = useState<QueuedCard | null>(null);
  /** Live play already sent; blocks double sends and holds the card until the server answers. */
  const [sentCardId, setSentCardId] = useState<string | null>(null);
  /** Order in which each hand card arrived this deal (drives the deal stagger). */
  const dealOrderRef = useRef<{ deal: string; order: Map<string, number> }>({
    deal: '',
    order: new Map(),
  });
  // Latest callbacks, so pending auto-play timers are not restarted by parent re-renders.
  const actionsRef = useRef({ onBid, onPlayCard, onNotify });
  actionsRef.current = { onBid, onPlayCard, onNotify };

  const round = match.round;
  const viewer = match.viewerSeat;
  const me = match.players[viewer];
  const isDealer = round?.dealerSeat === viewer;
  const isAfkReplaced = Boolean(afkUntil && afkUntil > Date.now());
  const isFreeMode = match.settings.ruleMode === 'qayd';
  const myHand = round?.myHand ?? [];
  const floorCard = round?.floorCard ?? null;

  // SINGLE PURE SELECTOR — all bidding, playing, hand, and panel states derived here!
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

  const totalSelectedProjects = getTotalSelectedProjects(selectedProjectCounts);

  // Reset round-scoped local UI state on new round / room
  useEffect(() => {
    setProjectsPanelOpen(false);
    setSawaPanelOpen(false);
    setPlannedBid(null);
    setQueuedCard(null);
    setSentCardId(null);
  }, [round?.dealNumber, match.roomId]);

  useEffect(() => {
    if (!sentCardId) return;
    const timer = window.setTimeout(() => setSentCardId(null), 1500);
    return () => window.clearTimeout(timer);
  }, [sentCardId]);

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

  // Discard stale planned bid whenever sub-state changes or predetermination is disabled
  useEffect(() => {
    if (!biddingPredetermination) {
      setPlannedBid(null);
      return;
    }
    if (!plannedBid || !round) return;
    if (round.biddingPhase !== plannedBid.biddingPhase) {
      setPlannedBid(null);
      if (round.biddingPhase !== 'settled') {
        actionsRef.current.onNotify(t('تغيّر الشراء قبل دورك، اختر من جديد'));
      }
    }
  }, [biddingPredetermination, plannedBid, round?.biddingPhase]);

  // Auto-fire planned bid ONLY when viewer's live turn arrives AND `isPlannedBidStillValid` passes!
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
      setQueuedCard(null);
      if (decision === 'blocked') {
        actionsRef.current.onNotify(t('الورقة اللي اخترتها ما تمشي على هذا اللون، اختر غيرها'));
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setQueuedCard(null);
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

  // Distance between neighbouring cards: a wide fan that never passes the dock's edges.
  const cardStep = Math.min(
    handCardW * (myHand.length > 4 ? 0.57 : 0.7),
    (dockWidth - 30 - handCardW) / Math.max(1, myHand.length - 1)
  );

  const isPhone = layoutMode === 'phone';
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
  /** Trays open just above the avatar, which stands out of the dock. */
  const trayGap = isPhone ? 78 : 48;
  const rowHeight = isPhone ? 116 : 98;
  const bidFontSize = [0, 42, 42, 42, 35, 30][Math.min(5, bidButtons.length)] - (isPhone ? 0 : 4);
  const playFontSize = (isFreeHokm ? 35 : 40) - (isPhone ? 0 : 4);

  const dealKey = `${match.roomId}-${round?.dealNumber ?? 0}`;
  if (dealOrderRef.current.deal !== dealKey) {
    dealOrderRef.current = { deal: dealKey, order: new Map() };
  }
  for (const c of myHand) {
    const { order } = dealOrderRef.current;
    if (!order.has(c.id)) order.set(c.id, order.size);
  }
  // Deal order around the table starts at the dealer's right.
  const mySeatOrder = round ? (viewer - round.dealerSeat + 3) % 4 : 0;
  const dealDelayFor = (cardId: string) => {
    const n = dealOrderRef.current.order.get(cardId) ?? 0;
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
    setSentCardId(cardId);
    actionsRef.current.onPlayCard(cardId);
  };

  const handleCardClick = (cardId: string) => {
    if (isAfkReplaced || !round || match.phase !== 'playing' || round.awaitingLastTrickFinalize) {
      return;
    }
    if (sentCardId || controls.hand.dimmedCardIds.includes(cardId)) return;
    if (controls.hand.canPlayCardNow) {
      if (!controls.hand.playableCardIds.includes(cardId)) return;
      setQueuedCard(null);
      sendCard(cardId);
      return;
    }
    if (controls.hand.canPreSelectCard) {
      setQueuedCard((prev) =>
        prev?.cardId === cardId
          ? null
          : {
              cardId,
              trickIndex: round.currentTrickIndex,
              hadLeadCard: round.currentTrick.length > 0 && !trickRevealActive,
            }
      );
    }
  };

  const handleSawaButtonClick = () => {
    const sb = controls.playing.sawaButton;
    if (!sb.enabled) return;

    // Rule: clicking Sawa with >4 cards shows localized error and NEVER emits `game:sawa`!
    if (sb.blockedMessageAr) {
      onNotify(t(sb.blockedMessageAr));
      return;
    }

    if (!sb.canSubmitNow) return;
    onCloseCatchPanel();
    setProjectsPanelOpen(false);
    setQueuedCard(null);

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

  const dimmedSet = new Set(controls.hand.dimmedCardIds);

  const calloutAccent =
    myCallout?.kind === 'ekka'
      ? 'say-ekka'
      : myCallout?.kind === 'double'
        ? 'say-double'
        : '';

  return (
    <div
      dir={dir()}
      className="relative flex flex-col items-center select-none w-full"
      style={{ width: `${dockWidth}px` }}
    >
      {/* Floating Self Callout Bubble */}
      {myCallout && (
        <div
          key={myCallout.id}
          dir={dir()}
          className={`animate-pop-in absolute z-[15] whitespace-nowrap rounded-2xl say px-7 py-1 text-[33px] font-bold ${calloutAccent}`}
          style={{ left: '60%', bottom: dockHeight + 14 }}
        >
          {t(myCallout.text)}
        </div>
      )}

      {/* Player Hand Fan (stable keys — never remounted on turns!) */}
      {myHand.length > 0 && (
        <div
          dir="ltr"
          data-testid="player-hand"
          className="relative z-10 w-full"
          style={{ height: handCardH, marginBottom: -handOverlap }}
        >
          {myHand.map((card, idx) => {
            const guidedBlocked = dimmedSet.has(card.id);
            const canPlayNow = controls.hand.canPlayCardNow && !guidedBlocked;
            const canClick = canPlayNow || (controls.hand.canPreSelectCard && !guidedBlocked);
            const isQueued = queuedCard?.cardId === card.id;

            const mid = (myHand.length - 1) / 2;
            const offset = idx - mid;
            const rot = offset * 1.6;
            const ty = offset * offset * (isPhone ? 4 : 2.6);

            return (
              <HandCard
                key={`${round?.dealNumber ?? 0}-${card.id}`}
                card={card}
                x={offset * cardStep}
                y={ty}
                rot={rot}
                zIndex={idx + 1}
                width={handCardW}
                height={handCardH}
                dealDelayMs={dealDelayFor(card.id)}
                isTrump={round?.mode === 'hokm' && round.trumpSuit === card.suit}
                canClick={canClick}
                dimmed={guidedBlocked}
                queued={isQueued}
                sent={sentCardId === card.id}
                // Fires on the press, before the card is released.
                onPlay={() => handleCardClick(card.id)}
              />
            );
          })}
        </div>
      )}

      {/* Machined Brushed Metallic Bottom Control Dock */}
      <div
        className="dock-surface relative z-20 w-full rounded-t-[34px] px-5 pt-3"
        style={{ height: dockHeight }}
      >
        {/* SLIM DOCKED TRAYS DIRECTLY ABOVE USERBOX (Qayd 3-Button Panel / Trick-1 Projects / Sawa Confirm) */}
        {controls.panels.catchPanelOpen && (
          <div className="absolute bottom-full left-[2%] z-30 w-[96%]" style={{ marginBottom: trayGap }}>
            <QaydCatchTray
              match={match}
              open={controls.panels.catchPanelOpen}
              layoutMode={layoutMode}
              onCatchAction={onCatchAction}
            />
          </div>
        )}

        {controls.panels.projectsPanelOpen && round?.mode && (
          <div className="absolute bottom-full left-[2%] z-30 w-[96%]" style={{ marginBottom: trayGap }}>
            <ProjectDeclarationPanel
              mode={round.mode}
              selectedCounts={selectedProjectCounts}
              onSelectType={onSelectProjectType}
            />
          </div>
        )}

        {controls.panels.sawaConfirmPanelOpen && (
          <div
            dir={dir()}
            data-testid="sawa-confirm-panel"
            style={{ marginBottom: trayGap }}
            className="animate-sawa-slide absolute bottom-full left-[2%] z-30 w-[96%] bg-[#36383c]/96 border-2 border-amber-400/50 rounded-t-[24px] rounded-b-[14px] px-5 py-4 shadow-[0_-8px_28px_rgba(0,0,0,0.5)] flex flex-col gap-3 select-none"
          >
            <p className="text-[22px] font-bold text-slate-100 text-center">
              {t('اضغط تأكيد السوا لإتمام السوا بالأوراق الحالية. بإمكانك التراجع بالضغط على إلغاء.')}
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                data-testid="btn-sawa-confirm"
                onClick={handleConfirmSawa}
                className="btn-go flex-1 py-3.5 rounded-2xl text-[26px] font-bold cursor-pointer"
              >
                {t('تأكيد السوا')}
              </button>
              <button
                type="button"
                data-testid="btn-sawa-cancel"
                onClick={() => setSawaPanelOpen(false)}
                className="btn-night px-8 py-3.5 rounded-2xl text-[25px] font-bold cursor-pointer"
              >
                {t('إلغاء')}
              </button>
            </div>
            <label className="flex items-center justify-center gap-2 text-[19px] font-semibold text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={dontConfirmSawaAgain}
                onChange={(e) => setDontConfirmSawaAgain(e.target.checked)}
                className="w-5 h-5 accent-amber-400"
              />
              <span>{t('لا تكرر هذا التأكيد')}</span>
            </label>
          </div>
        )}

        {/* Top Strip of Userbox */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-2"
          style={{ height: isPhone ? 62 : 66, marginBottom: isPhone ? 14 : 8 }}>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="bg-gradient-to-b from-[#efe0be] to-[#d4ba88] text-[#452e14] border border-white/60 text-[20px] font-bold px-3 py-0.5 rounded-lg shadow-sm">
              {isSpectator ? t('مشاهد') : t('لاعب')}
            </span>
            {isDealer && (
              <span className="shrink-0 rounded-lg bg-[#ffe21f] px-3 py-0.5 text-[21px] font-bold text-slate-900 shadow">
                {t('الموزع')}
              </span>
            )}
            <span className="text-[27px] font-bold text-white truncate max-w-[210px]">
              {me.name}
            </span>
            {(iAmBuyer || iAmTentativeHokm) && round && (
              <span
                data-testid="my-contract-pill"
                className="bg-white text-slate-900 border-2 border-amber-400 rounded-xl px-3.5 py-0.5 text-[21px] font-bold shadow flex items-center gap-1 shrink-0"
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
                    className={
                      myContractIsRed
                        ? 'text-red-600 text-[25px] leading-none'
                        : 'text-slate-900 text-[25px] leading-none'
                    }
                  >
                    {SUIT_SYMBOLS[myContractSuit]}
                  </span>
                )}
                {iAmBuyer && round.doubleLevel !== 1 && (
                  <span className="text-orange-600 text-[19px]">
                    {round.doubleLevel === 'gahwa' ? t('قهوة') : `×${round.doubleLevel}`}
                  </span>
                )}
              </span>
            )}
          </div>

          {/* Centered Player Avatar + Warm Active-Turn Glow + Countdown Ring */}
          <div className="relative shrink-0 z-30" style={{ marginTop: isPhone ? -76 : -44 }}>
            <div
              className={[
                'relative rounded-full border-4 border-white team-us overflow-hidden shadow-2xl flex items-center justify-center transition-shadow duration-200',
                isMyTurn ? 'turn-seat-glow' : '',
              ].join(' ')}
              style={{ width: avatarSize, height: avatarSize }}
            >
              {me.avatarUrl ? (
                <img src={me.avatarUrl} alt={me.name} className="w-full h-full object-cover" />
              ) : (
                <span className="text-[50px] font-bold">{me.name.slice(0, 1)}</span>
              )}
              {isMyTurn && turnTotalSec > 0 && (
                <CircularTimer
                  deadlineAt={turnDeadlineAt}
                  totalSec={turnTotalSec}
                  size={avatarSize - 8}
                />
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 justify-end min-w-[160px]">
            {!isSpectator && (
              <button
                type="button"
                onClick={() => onSendEmote(HYPE_EMOTE)}
                className="btn-sand relative after:absolute after:-inset-5 w-[64px] h-[48px] rounded-xl flex items-center justify-center cursor-pointer shrink-0"
                title={t('حماس')}
              >
                <Flame className="w-7 h-7 text-slate-800" />
              </button>
            )}
          </div>
        </div>

        {/* Authoritative Controls Row */}
        <div
          className="w-full flex items-center justify-center"
          style={{ height: rowHeight }}
        >
          {match.phase === 'waiting' ? (
            <div className="text-center text-[25px] font-bold text-slate-300/80">
              {t('جاهز لبدء الصكة')}
            </div>
          ) : isSpectator ? (
            <div className="text-center text-[24px] font-bold text-slate-300/80">
              {t('أنت مشاهد')}
            </div>
          ) : isAfkReplaced ? (
            <div
              data-testid="afk-dock-banner"
              className="w-full flex items-center justify-between gap-4 bg-black/35 border border-white/15 rounded-2xl px-6 py-3.5"
            >
              <span className="text-[26px] font-bold text-slate-200">
                {t('تم استبدالك بالكمبيوتر حتى نهاية الجولة')}
              </span>
              <button
                type="button"
                onClick={onReturnFromAfk}
                className="btn-go px-8 py-2.5 rounded-xl text-white font-bold text-[24px] cursor-pointer shrink-0"
              >
                {t('العودة للعب')}
              </button>
            </div>
          ) : match.phase === 'cutting' && round && isMyTurn ? (
            <div className="w-full flex items-center justify-center gap-5 px-4">
              <input
                type="range"
                min={6}
                max={26}
                value={cutVal}
                onChange={(e) => setCutVal(Number(e.target.value))}
                className="flex-1 h-4 accent-amber-400 cursor-pointer"
              />
              <button
                type="button"
                onClick={() => onCut(cutVal)}
                className="btn-sand px-10 py-4 rounded-2xl font-bold text-[30px] cursor-pointer"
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
              className="w-full h-full flex items-stretch justify-center"
              style={{ gap: bidButtons.length > 3 ? 12 : 24, fontSize: bidFontSize }}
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
                      'animate-btn-in flex-1 px-2 rounded-2xl font-bold cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap',
                    ].join(' ')}
                  >
                    <span>{t(btn.labelAr)}</span>
                    {displaySuit && (
                      <span
                        className={
                          `suit-chip leading-none ${isRedSuit ? 'text-red-600' : 'text-slate-900'}`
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
              className="w-full h-full flex items-stretch justify-between gap-4 relative"
              style={{ fontSize: playFontSize }}
            >
              {showEmotes && (
                <div className="animate-pop-in absolute bottom-full left-0 mb-5 bg-[#2a2d33]/96 border-2 border-amber-400/75 rounded-3xl p-4 grid grid-cols-2 gap-2.5 shadow-2xl w-[420px] z-50">
                  {QUICK_EMOTES.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        onSendEmote(em);
                        setShowEmotes(false);
                      }}
                      className="btn-night px-4 py-3 rounded-xl hover:brightness-115 text-[23px] font-bold text-white cursor-pointer"
                    >
                      {t(em)}
                    </button>
                  ))}
                </div>
              )}

              {/* >4 cards: shows the exact error and does NOT emit `game:sawa` */}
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
              >
                <span>
                  {t('المشاريع')}
                  {controls.playing.projectsButton.enabled && totalSelectedProjects > 0
                    ? ` (${totalSelectedProjects})`
                    : ''}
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
                    controls.panels.catchPanelOpen ? 'btn-gold' : undefined
                  )}
                >
                  <span>{t('قيدها')}</span>
                </button>
              )}

              {/* 5. Emotes Circle */}
              <button
                type="button"
                onClick={() => setShowEmotes((v) => !v)}
                className="btn-sand btn-round aspect-square h-full rounded-full flex flex-col items-center justify-center shrink-0 cursor-pointer"
                title={t('تعابير')}
              >
                <Smile className="w-9 h-9 text-slate-800" />
                <span className="text-[21px] font-bold leading-none text-slate-800 mt-1">
                  {t('تعابير')}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
