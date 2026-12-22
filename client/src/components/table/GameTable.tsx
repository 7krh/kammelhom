import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  BidActionType,
  Callout,
  ClientMatchView,
  DoubleActionType,
  HokmOpenMode,
  MatchSettings,
  OnlineFailure,
  PlayerReportReason,
  ProjectType,
  QaydClaim,
  RankedResult,
  Seat,
  Suit,
} from '@kammelhom/engine';
import { Play } from 'lucide-react';
import { soundEngine } from '../../audio/sounds';
import { computeTableControlsState } from '../../gameplay/controlsState';
import {
  ProjectSelectionCounts,
  createEmptyProjectCounts,
  getTotalSelectedProjects,
  incrementProjectSelection,
} from '../../gameplay/projectSelection';
import { CatchDispatchPayload } from '../../gameplay/qaydState';
import { ReferenceStage } from '../../layout/ReferenceStage';
import { SEAT_HEIGHT, getStageRegion } from '../../layout/stageAdapter';
import { RoomMeta, UserPreferences } from '../../net/useGameSocket';
import { AfkModal } from '../modals/AfkModal';
import { QaydInspectModal } from '../modals/QaydModal';
import { RoundSummaryModal } from '../modals/RoundSummaryModal';
import { ScoreboardModal } from '../modals/ScoreboardModal';
import { BottomDock } from './BottomDock';
import { CelebrationOverlay } from './CelebrationOverlay';
import { ProjectRevealLayer } from './ProjectDeclarationPanel';
import { LeaveRankedDialog, ReportPlayerDialog } from './RankedTable';
import { SeatBadge } from './SeatBadge';
import { PhoneChatSheet, TableTopbar } from './SidePanel';
import { TrickArea } from './TrickArea';
import { VsIntroOverlay } from './VsIntroOverlay';
import { dir, t } from '../../i18n';

const ReportDialog = lazy(() => import('../report/ReportDialog'));

interface GameTableProps {
  match: ClientMatchView;
  meta: RoomMeta;
  connected: boolean;
  inDiscord: boolean;
  preferences?: UserPreferences;
  onUpdatePrefs?: (patch: Partial<UserPreferences>) => void;
  onUpdateSettings: (settings: Partial<MatchSettings>) => void;
  onSwitchSeat: (seat: Seat) => void;
  onStartGame: () => void;
  onCut: (cutIndex: number) => void;
  onBid: (action: BidActionType, suit?: Suit) => void;
  onDouble: (action: DoubleActionType, openMode?: HokmOpenMode) => void;
  onDeclareProjects: (input?: string[] | Partial<Record<ProjectType, number>>) => void;
  onPlayCard: (
    cardId: string,
    options?: {
      projectCounts?: Partial<Record<ProjectType, number>>;
      declareEkka?: boolean;
    }
  ) => void;
  onClaimSawa: () => void;
  onAcceptSawa: () => void;
  onTakeTrick: () => void;
  onOpenQayd: () => void;
  onCancelQayd: () => void;
  onSubmitQayd: (claim: QaydClaim) => void;
  onQuickQayd: (kind: 'wrong_sawa' | 'wrong_ekka') => void;
  onDismissQaydVerdict: () => void;
  onNextRound: () => void;
  onToggleAutoPlay?: () => void;
  onReturnFromAfk: () => void;
  onSendChat: (text: string) => void;
  onSendEmote: (text: string) => void;
  onLeave: () => void;
  onNotify: (msg: string) => void;
  /** Null until the match has been counted. */
  rankedResult?: RankedResult | null;
  onReportPlayer?: (seat: Seat, reason: PlayerReportReason) => Promise<{ ok: true } | OnlineFailure>;
}

export const GameTable: React.FC<GameTableProps> = ({
  match,
  meta,
  connected,
  preferences,
  onUpdatePrefs,
  onUpdateSettings: _onUpdateSettings,
  onSwitchSeat,
  onStartGame,
  onCut,
  onBid,
  onDouble: _onDouble,
  onPlayCard,
  onClaimSawa,
  onAcceptSawa: _onAcceptSawa,
  onTakeTrick,
  onOpenQayd,
  onCancelQayd,
  onSubmitQayd,
  onQuickQayd,
  onDismissQaydVerdict,
  onNextRound,
  onReturnFromAfk,
  onSendChat,
  onSendEmote,
  onLeave,
  onNotify,
  rankedResult = null,
  onReportPlayer,
}) => {
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const lastSeenChatLenRef = useRef(meta.chat.length);
  const [open, setOpen] = useState<'leave' | 'problem' | 'player' | null>(null);
  const [muted, setMuted] = useState(soundEngine.muted);
  const [showVsIntro, setShowVsIntro] = useState(false);
  const [catchPanelOpen, setCatchPanelOpen] = useState(false);
  /** One-shot manual Ekka declaration for Free Hokm lead plays. */
  const [manualEkkaArmed, setManualEkkaArmed] = useState(false);
  const [selectedProjectCounts, setSelectedProjectCounts] = useState<ProjectSelectionCounts>(
    () => createEmptyProjectCounts()
  );
  const shownVsMatchRef = useRef<string>('');

  useEffect(() => {
    if (showChatDrawer) {
      setUnreadChatCount(0);
      lastSeenChatLenRef.current = meta.chat.length;
      return;
    }
    if (meta.chat.length > lastSeenChatLenRef.current) {
      const added = meta.chat.slice(lastSeenChatLenRef.current);
      const nonSystem = added.filter((m) => !m.isSystem).length;
      if (nonSystem > 0) {
        setUnreadChatCount((c) => c + nonSystem);
      }
    }
    lastSeenChatLenRef.current = meta.chat.length;
  }, [meta.chat, showChatDrawer]);

  // Show the VS entrance STRICTLY ONCE per match start
  useEffect(() => {
    if (match.phase === 'waiting') {
      shownVsMatchRef.current = '';
      setShowVsIntro(false);
      return;
    }
    if (
      match.round?.roundNumber === 1 &&
      shownVsMatchRef.current !== match.roomId
    ) {
      shownVsMatchRef.current = match.roomId;
      setShowVsIntro(true);
    }
  }, [match.roomId, match.phase, match.round?.roundNumber]);

  const viewer = match.viewerSeat;
  const round = match.round;

  // Counter-clockwise seats relative to viewer
  const seatBottom = viewer;
  const seatRight = ((viewer + 1) % 4) as Seat;
  const seatTop = ((viewer + 2) % 4) as Seat;
  const seatLeft = ((viewer + 3) % 4) as Seat;

  const getRelativePosition = (seat: Seat): 'bottom' | 'right' | 'top' | 'left' => {
    if (seat === seatBottom) return 'bottom';
    if (seat === seatRight) return 'right';
    if (seat === seatTop) return 'top';
    return 'left';
  };

  const latestCalloutBySeat = useMemo(() => {
    const map: Partial<Record<Seat, Callout>> = {};
    const now = Date.now();
    for (const c of match.callouts) {
      if (now - c.createdAt < 4500) {
        map[c.seat] = c;
      }
    }
    return map;
  }, [match.callouts]);

  const activeTurnSeat =
    round === null
      ? null
      : match.phase === 'doubling'
        ? (round.doubleTurnSeat ?? round.turnSeat)
        : match.phase === 'playing' ||
            match.phase === 'bidding_r1' ||
            match.phase === 'bidding_hokm_confirm' ||
            match.phase === 'bidding_r2' ||
            match.phase === 'cutting'
          ? round.turnSeat
          : null;

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.muted = next;
    if (next) soundEngine.cancelAll();
  };

  const isRanked = meta.contest?.kind === 'ranked';
  const inMatch = match.phase !== 'waiting' && match.phase !== 'match_over';
  const handleLeave = () => (isRanked && inMatch ? setOpen('leave') : onLeave());
  const showFromDrawer = (window: 'problem' | 'player') => {
    setShowChatDrawer(false);
    setOpen(window);
  };

  const handleShare = () => {
    navigator.clipboard?.writeText(match.roomId).catch(() => {});
    onNotify(t('تم نسخ كود الجلسة: {0}', match.roomId));
  };

  const myAfkUntil = meta.afkUntilBySeat[viewer] ?? null;
  const tableControls = computeTableControlsState(match, {
    isSpectator: Boolean(meta.isSpectator),
    isAfkReplaced: Boolean(myAfkUntil && myAfkUntil > Date.now()),
    trickRevealActive: Boolean(meta.trickReveal),
    manualEkkaArmed,
    catchPanelOpen,
  });

  // Reset trays & round-scoped flags cleanly on round/phase boundaries
  useEffect(() => {
    if (
      match.phase === 'round_over' ||
      match.phase === 'match_over' ||
      match.phase === 'waiting' ||
      match.phase === 'qayd_review'
    ) {
      setCatchPanelOpen(false);
    }
  }, [match.phase]);

  useEffect(() => {
    setSelectedProjectCounts(createEmptyProjectCounts());
    setManualEkkaArmed(false);
    setCatchPanelOpen(false);
  }, [match.roomId, round?.dealNumber]);

  useEffect(() => {
    if (!tableControls.playing.manualEkka.enabled && manualEkkaArmed) {
      setManualEkkaArmed(false);
    }
  }, [tableControls.playing.manualEkka.enabled, manualEkkaArmed]);

  const handleToggleManualEkka = () => {
    setManualEkkaArmed((prev) => !prev);
  };

  const handleSelectProjectType = (type: ProjectType) => {
    if (!round?.mode) return;
    setSelectedProjectCounts((prev) =>
      incrementProjectSelection(prev, type, round.mode!)
    );
  };

  const handlePlayCard = (cardId: string) => {
    let projectCounts: Partial<Record<ProjectType, number>> | undefined;
    if (
      round &&
      round.currentTrickIndex === 0 &&
      round.declaredProjects[viewer].length === 0 &&
      getTotalSelectedProjects(selectedProjectCounts) > 0
    ) {
      projectCounts = { ...selectedProjectCounts };
      setSelectedProjectCounts(createEmptyProjectCounts());
    }
    const declareEkka = manualEkkaArmed && tableControls.playing.manualEkka.enabled;
    if (manualEkkaArmed) setManualEkkaArmed(false);
    setCatchPanelOpen(false);
    onPlayCard(cardId, { projectCounts, declareEkka });
  };

  const handleToggleCatchPanel = () => {
    // `CatchButtons`: NO invented catch-open sound when toggling the 3-button panel!
    setCatchPanelOpen((prev) => !prev);
  };

  // Qayd dispatch (board sound fires strictly on `qayd_review` entry!)
  const handleCatchAction = (payload: CatchDispatchPayload) => {
    setCatchPanelOpen(false);
    if (payload.kind === 'open_cards') {
      onOpenQayd();
    } else {
      onQuickQayd(payload.kind);
    }
  };

  const tentativeSuit = round?.hokm2Pending
    ? null
    : (round?.tentativeHokmSuit ?? round?.floorCard?.suit ?? null);

  return (
    <>
      <ReferenceStage topbarHeight={(stage) => getStageRegion(stage).topbarHeight}>
        {(stage) => {
          const region = getStageRegion(stage);
          const seatOffset = (x: number, y: number) => ({
            x: (x - region.playgroundCenterX) / region.playgroundScale,
            y: (y - region.playgroundCenterY) / region.playgroundScale,
          });

          return (
            <div
              data-testid="game-reference-stage"
              data-layout-mode={stage.mode}
              className="kammelhom-stage relative w-full h-full overflow-x-visible overflow-y-clip"
            >
              {/* UNIFIED COMPACT TOPBAR (BOTH Desktop & Phone — ZERO permanent sidebar!) */}
              <div className="absolute top-0 left-0 z-40">
                <TableTopbar
                  match={match}
                  contest={meta.contest}
                  width={region.canvasW}
                  height={region.topbarHeight}
                  connected={connected}
                  muted={muted}
                  unreadChatCount={unreadChatCount}
                  onToggleMute={toggleMute}
                  onShare={handleShare}
                  onOpenScoreboard={() => setShowScoreboard(true)}
                  onOpenDrawer={() => setShowChatDrawer(true)}
                  onLeave={handleLeave}
                />
              </div>

              {/* SADU RUG, seen from straight above */}
              <img
                src="/assets/table/sadu-flat.webp"
                alt={t('بساط السدو')}
                draggable={false}
                className="pointer-events-none absolute z-10 max-w-none select-none rounded-[6px] shadow-[0_10px_26px_rgba(45,28,10,0.4)]"
                style={{
                  left: region.playgroundCenterX - region.rugWidth / 2,
                  top: region.playgroundCenterY - region.rugHeight / 2,
                  width: region.rugWidth,
                  height: region.rugHeight,
                }}
              />

              {/* TOP OPPONENT SEAT (Partner — خويك) */}
              <div
                className="absolute z-30 origin-top -translate-x-1/2"
                style={{
                  scale: region.seatScale,
                  left: `${region.playgroundCenterX}px`,
                  top: `${region.topSeatTop}px`,
                }}
              >
                <SeatBadge
                  player={match.players[seatTop]}
                  position="top"
                  isTurn={activeTurnSeat === seatTop}
                  turnDeadlineAt={activeTurnSeat === seatTop ? meta.turnDeadlineAt : null}
                  turnTotalSec={meta.turnTotalSec}
                  isDealer={round?.dealerSeat === seatTop}
                  isBuyer={round?.buyerSeat === seatTop}
                  isTentativeHokm={round?.tentativeHokmSeat === seatTop && !round.mode}
                  ashkalUsed={Boolean(round?.ashkalUsed)}
                  mode={round?.mode ?? null}
                  trumpSuit={round?.trumpSuit ?? null}
                  tentativeSuit={tentativeSuit}
                  doubleLevel={round?.doubleLevel ?? 1}
                  cardCount={round?.handCounts[seatTop] ?? 0}
                  sawaRevealedHand={
                    match.phase === 'sawa_pending' ? round?.revealedHands[seatTop] : undefined
                  }
                  callout={latestCalloutBySeat[seatTop]}
                  canClickToSit={match.phase === 'waiting' && match.players[seatTop].isBot}
                  onSitClick={() => onSwitchSeat(seatTop)}
                />
              </div>

              {/* LEFT OPPONENT SEAT */}
              <div
                className="absolute z-30 -translate-x-1/2 -translate-y-1/2"
                style={{
                  scale: region.seatScale,
                  left: `${region.leftSeatLeft}px`,
                  top: `${region.sideSeatY}px`,
                }}
              >
                <SeatBadge
                  player={match.players[seatLeft]}
                  position="left"
                  isTurn={activeTurnSeat === seatLeft}
                  turnDeadlineAt={activeTurnSeat === seatLeft ? meta.turnDeadlineAt : null}
                  turnTotalSec={meta.turnTotalSec}
                  isDealer={round?.dealerSeat === seatLeft}
                  isBuyer={round?.buyerSeat === seatLeft}
                  isTentativeHokm={round?.tentativeHokmSeat === seatLeft && !round.mode}
                  ashkalUsed={Boolean(round?.ashkalUsed)}
                  mode={round?.mode ?? null}
                  trumpSuit={round?.trumpSuit ?? null}
                  tentativeSuit={tentativeSuit}
                  doubleLevel={round?.doubleLevel ?? 1}
                  cardCount={round?.handCounts[seatLeft] ?? 0}
                  sawaRevealedHand={
                    match.phase === 'sawa_pending' ? round?.revealedHands[seatLeft] : undefined
                  }
                  callout={latestCalloutBySeat[seatLeft]}
                  canClickToSit={match.phase === 'waiting' && match.players[seatLeft].isBot}
                  onSitClick={() => onSwitchSeat(seatLeft)}
                />
              </div>

              {/* RIGHT OPPONENT SEAT */}
              <div
                className="absolute z-30 -translate-x-1/2 -translate-y-1/2"
                style={{
                  scale: region.seatScale,
                  left: `${region.rightSeatLeft}px`,
                  top: `${region.sideSeatY}px`,
                }}
              >
                <SeatBadge
                  player={match.players[seatRight]}
                  position="right"
                  isTurn={activeTurnSeat === seatRight}
                  turnDeadlineAt={activeTurnSeat === seatRight ? meta.turnDeadlineAt : null}
                  turnTotalSec={meta.turnTotalSec}
                  isDealer={round?.dealerSeat === seatRight}
                  isBuyer={round?.buyerSeat === seatRight}
                  isTentativeHokm={round?.tentativeHokmSeat === seatRight && !round.mode}
                  ashkalUsed={Boolean(round?.ashkalUsed)}
                  mode={round?.mode ?? null}
                  trumpSuit={round?.trumpSuit ?? null}
                  tentativeSuit={tentativeSuit}
                  doubleLevel={round?.doubleLevel ?? 1}
                  cardCount={round?.handCounts[seatRight] ?? 0}
                  sawaRevealedHand={
                    match.phase === 'sawa_pending' ? round?.revealedHands[seatRight] : undefined
                  }
                  callout={latestCalloutBySeat[seatRight]}
                  canClickToSit={match.phase === 'waiting' && match.players[seatRight].isBot}
                  onSitClick={() => onSwitchSeat(seatRight)}
                />
              </div>

              {/* COMPACT WAITING ROOM START CARD (NO duplicate settings toggles — already chosen in Lobby!) */}
              {match.phase === 'waiting' && (
                <div
                  className="absolute z-30 -translate-x-1/2 -translate-y-1/2 land:-translate-y-[34%]"
                  style={{ left: region.playgroundCenterX, top: region.playgroundCenterY }}
                >
                  <div
                    dir={dir()}
                    data-testid="waiting-room-card"
                    className="paper animate-modal-in p-7 w-[590px] text-center flex flex-col gap-4"
                  >
                    <div className="flex flex-col items-center gap-2">
                      <h2 className="text-[42px] font-bold leading-tight">
                        {t('جلسة')} <span dir="ltr">#{match.roomId}</span>
                      </h2>
                      <div className="flex items-center justify-center gap-2.5 text-[28px] font-bold">
                        <span className="px-4 rounded-xl bg-[#ead7b0]">
                          {match.settings.ruleMode === 'qayd' ? t('حر') : t('محدود')}
                        </span>
                        <span className="px-4 rounded-xl bg-[#ead7b0]">
                          {match.settings.turnTimeoutSec === 0
                            ? t('وقت مفتوح')
                            : t('{0}ث للدور', match.settings.turnTimeoutSec)}
                        </span>
                      </div>
                    </div>

                    <p className="text-[28px] leading-snug font-semibold">
                      {t('اضغط على أي مقعد فارغ لتبديل مكانك')}
                    </p>

                    <button
                      type="button"
                      data-testid="waiting-start-btn"
                      onClick={onStartGame}
                      className="btn-go w-full py-5 mb-1 rounded-2xl font-bold text-[36px] flex items-center justify-center gap-3 cursor-pointer"
                    >
                      <Play className="w-9 h-9 fill-current" />
                      <span>{t('ابدأ الصكة')}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* PLAYGROUND CENTER (Dead-center over the Sadu Carpet) */}
              {match.phase !== 'waiting' && (
                <div
                  className="absolute z-20 flex items-center justify-center"
                  style={{
                    left: `${region.playgroundCenterX}px`,
                    top: `${region.playgroundCenterY}px`,
                    width: '0px',
                    height: '0px',
                  }}
                >
                  <TrickArea
                    match={match}
                    playgroundScale={region.playgroundScale}
                    cardSlots={region.cardSlots}
                    tapLabelY={region.tapLabelY}
                    cardW={region.cardW}
                    cardH={region.cardH}
                    seatOffsets={{
                      bottom: seatOffset(region.playgroundCenterX, region.canvasH - 130),
                      top: seatOffset(region.playgroundCenterX, region.topSeatTop + (SEAT_HEIGHT * region.seatScale) / 2),
                      left: seatOffset(region.leftSeatLeft, region.sideSeatY),
                      right: seatOffset(region.rightSeatLeft, region.sideSeatY),
                    }}
                    trickReveal={meta.trickReveal}
                    onTakeTrick={onTakeTrick}
                    getRelativePosition={getRelativePosition}
                  />
                </div>
              )}

              <ProjectRevealLayer
                region={region}
                projectsBySeat={round?.placedProjectsBySeat}
                getRelativePosition={getRelativePosition}
              />

              {/* CENTERED 1080-WIDE BOTTOM DOCK + HAND + SLIM TRAYS */}
              <div
                className="absolute bottom-0 z-30"
                style={{
                  left: `${region.bottomPanelLeft}px`,
                  width: `${region.bottomPanelWidth}px`,
                }}
              >
                <BottomDock
                  match={match}
                  layoutMode={stage.mode}
                  dockWidth={region.bottomPanelWidth}
                  handWidth={region.handWidth}
                  dockHeight={region.dockHeight}
                  handOverlap={region.handOverlap}
                  handCardW={region.handCardW}
                  handCardH={region.handCardH}
                  isMyTurn={activeTurnSeat === viewer}
                  isSpectator={Boolean(meta.isSpectator)}
                  trickRevealActive={Boolean(meta.trickReveal)}
                  turnDeadlineAt={activeTurnSeat === viewer ? meta.turnDeadlineAt : null}
                  turnTotalSec={meta.turnTotalSec}
                  afkUntil={myAfkUntil}
                  onReturnFromAfk={onReturnFromAfk}
                  biddingPredetermination={Boolean(preferences?.biddingPredetermination)}
                  sawaConfirmation={preferences?.sawaConfirmation ?? true}
                  onDisableSawaConfirmation={() =>
                    onUpdatePrefs?.({ sawaConfirmation: false })
                  }
                  manualEkkaArmed={manualEkkaArmed}
                  onToggleManualEkka={handleToggleManualEkka}
                  selectedProjectCounts={selectedProjectCounts}
                  onSelectProjectType={handleSelectProjectType}
                  myCallout={latestCalloutBySeat[viewer]}
                  onCut={onCut}
                  onBid={onBid}
                  onPlayCard={handlePlayCard}
                  onClaimStandardSawa={onClaimSawa}
                  onToggleCatchPanel={handleToggleCatchPanel}
                  onCatchAction={handleCatchAction}
                  catchPanelOpen={catchPanelOpen}
                  onCloseCatchPanel={() => setCatchPanelOpen(false)}
                  onSendEmote={onSendEmote}
                  onNotify={onNotify}
                />
              </div>

              {/* DEAD-CENTERED OVERLAYS & MODALS */}
              {showVsIntro && (
                <VsIntroOverlay
                  match={match}
                  onComplete={() => setShowVsIntro(false)}
                />
              )}

              <CelebrationOverlay match={match} />

              {showScoreboard && (
                <ScoreboardModal match={match} onClose={() => setShowScoreboard(false)} />
              )}

              {myAfkUntil && myAfkUntil > Date.now() && (
                <AfkModal afkUntil={myAfkUntil} onReturn={onReturnFromAfk} />
              )}

              {/* `اكشف الورق` Qayd 2-Card Inspection & Verdict Modal */}
              <QaydInspectModal
                match={match}
                layoutMode={stage.mode}
                onSubmitQayd={onSubmitQayd}
                onCancelQayd={onCancelQayd}
                onDismissVerdict={onDismissQaydVerdict}
              />

              {(match.phase === 'round_over' || match.phase === 'match_over') && (
                <RoundSummaryModal
                  match={match}
                  contest={meta.contest}
                  rankedResult={rankedResult}
                  onNextRound={onNextRound}
                  onRematch={onStartGame}
                  onLeave={onLeave}
                />
              )}
            </div>
          );
        }}
      </ReferenceStage>

      {/* Native 1:1 viewport Chat & Spectators Sliding Sheet (BOTH Desktop & Phone!) */}
      <PhoneChatSheet
        open={showChatDrawer}
        roomId={match.roomId}
        chat={meta.chat}
        spectators={meta.spectators}
        contest={meta.contest}
        emotesOnly={isRanked && inMatch}
        onShare={handleShare}
        onSendChat={onSendChat}
        onSendEmote={(text) => {
          onSendEmote(text);
          setShowChatDrawer(false);
        }}
        onReportProblem={() => showFromDrawer('problem')}
        onReportPlayer={onReportPlayer && meta.contest && !meta.isSpectator ? () => showFromDrawer('player') : undefined}
        onClose={() => setShowChatDrawer(false)}
      />

      {open === 'leave' && inMatch && <LeaveRankedDialog onLeave={onLeave} onStay={() => setOpen(null)} />}
      {open === 'player' && onReportPlayer && (
        <ReportPlayerDialog
          match={match}
          onReport={onReportPlayer}
          onNotify={onNotify}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'problem' && (
        <Suspense>
          <ReportDialog screen={`table/${match.phase}`} onClose={() => setOpen(null)} />
        </Suspense>
      )}
    </>
  );
};
