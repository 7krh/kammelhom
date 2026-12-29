import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazy } from '../../lazy';
import {
  BidActionType,
  Callout,
  Card,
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
  teamOf,
  partnerOf,
} from '@kammelhom/engine';
import { hearOwnCard } from '../../audio/gameAudio';
import { computeTableControlsState } from '../../gameplay/controlsState';
import { turnSeatOf } from '../../gameplay/turn';
import {
  ProjectSelectionCounts,
  createEmptyProjectCounts,
  getTotalSelectedProjects,
  incrementProjectSelection,
} from '../../gameplay/projectSelection';
import { CatchDispatchPayload } from '../../gameplay/qaydState';
import { ReferenceStage } from '../../layout/ReferenceStage';
import { useCalm } from '../../animations/useMotion';
import { handTop, SEAT_HEIGHT, getStageRegion, pilePoint } from '../../layout/stageAdapter';
import { RoomMeta, UserPreferences } from '../../net/useGameSocket';
import { toggleMuted, useMuted } from '../settings/useMuted';
import { PipEdge, PipFit } from './Pip';
import { AfkModal } from '../modals/AfkModal';
import { Leaving } from '../modals/Leaving';
import { QaydInspectModal } from '../modals/QaydModal';
import { RoundSummaryModal } from '../modals/RoundSummaryModal';
import { ScoreboardModal } from '../modals/ScoreboardModal';
import { BottomDock } from './BottomDock';
import { CelebrationOverlay, useKabootPictures } from './CelebrationOverlay';
import { ContractStamp } from './ContractStamp';
import { FirstHint } from './FirstHint';
import { ProjectThrows } from './ProjectThrows';
import { Rug } from './Rug';
import { SawaThrow, useSawaShow } from './SawaThrow';
import { LeaveMatchDialog, ReportPlayerDialog } from './RankedTable';
import { SeatBadge } from './SeatBadge';
import { SeatShadow } from './SeatShadow';
import { SeatCheer } from './SeatCheer';
import { PhoneChatSheet, TableTopbar } from './SidePanel';
import { TrickArea } from './TrickArea';
import { VsIntroOverlay } from './VsIntroOverlay';
import { WaitingRoom } from './WaitingRoom';
import { useSocial } from '../social/useSocial';
import { WonPiles, tricksWon } from './WonPiles';
import { t } from '../../i18n';
import { isStill } from '../../animations/cardMotion';


/** With no answer after this long, the card goes back to the hand. */
const ANSWER_MS = 3000;

interface GameTableProps {
  match: ClientMatchView;
  meta: RoomMeta;
  connected: boolean;
  inDiscord: boolean;
  preferences?: UserPreferences;
  onUpdatePrefs?: (patch: Partial<UserPreferences>) => void;
  onSettings?: () => void;
  onUpdateSettings: (settings: Partial<MatchSettings>) => void;
  onSetSeat?: (seat: Seat, to: 'open' | 'bot') => Promise<{ ok: boolean }>;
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
  ) => void | Promise<{ ok: boolean }>;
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
  onSendEmote: (id: string) => void;
  onLeave: () => void;
  onNotify: (msg: string) => void;
  /** Null until the match has been counted. */
  rankedResult?: RankedResult | null;
  onSupport?: () => void;
  onReportPlayer?: (seat: Seat, reason: PlayerReportReason) => Promise<{ ok: true } | OnlineFailure>;
  /** In a replay: every hand lies open. */
  openHands?: Record<Seat, Card[]>;
  /** In a replay: a tap on a player goes to their place. */
  onSeat?: (seat: Seat) => void;
}

export const GameTable: React.FC<GameTableProps> = ({
  match,
  meta,
  connected,
  inDiscord,
  preferences,
  onUpdatePrefs,
  onSettings = () => {},
  onUpdateSettings,
  onSetSeat = async () => ({ ok: false }),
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
  onSupport,
  onReportPlayer,
  openHands,
  onSeat,
}) => {
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const { said, unread: unreadChatCount } = useSocial(match, meta, connected, showChatDrawer);
  const [open, setOpen] = useState<'leave' | 'player' | null>(null);
  const muted = useMuted();
  const [showVsIntro, setShowVsIntro] = useState(false);
  const [catchPanelOpen, setCatchPanelOpen] = useState(false);
  /** One-shot manual Ekka declaration for Free Hokm lead plays. */
  const [manualEkkaArmed, setManualEkkaArmed] = useState(false);
  const [selectedProjectCounts, setSelectedProjectCounts] = useState<ProjectSelectionCounts>(
    () => createEmptyProjectCounts()
  );
  const [thrownCard, setThrownCard] = useState<Card | null>(null);
  const shownVsMatchRef = useRef<string>(isStill() ? match.roomId : '');

  // Show the VS entrance once per match start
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

  const sawaShow = useSawaShow(match);
  /** Cards lying open on the rug are no longer in the hand. */
  const cardsHeld = (seat: Seat) => (sawaShow?.hands[seat] ? 0 : (round?.handCounts[seat] ?? 0));

  // Still in the hand as far as the server has said
  const sentCard =
    match.phase === 'playing' && thrownCard && round?.myHand.some((c) => c.id === thrownCard.id) ? thrownCard : null;
  useEffect(() => {
    if (!thrownCard) return;
    const id = window.setTimeout(() => setThrownCard(null), ANSWER_MS);
    return () => window.clearTimeout(id);
  }, [thrownCard]);

  // Sawa takes the rest at once: they join the piles after its cards are gathered
  const won = tricksWon(match, Boolean(meta.trickReveal));
  const lastWonRef = useRef(won);
  if (!sawaShow) lastWonRef.current = won;

  const latestCalloutBySeat = useMemo(() => {
    const map: Partial<Record<Seat, Callout>> = {};
    const now = Date.now();
    for (const c of match.callouts) {
      if (!c.emote && now - c.createdAt < 4500) {
        map[c.seat] = c;
      }
    }
    return map;
  }, [match.callouts]);

  const activeTurnSeat = turnSeatOf(match);
  const calm = useCalm();
  const trickWinner = meta.trickReveal && !meta.trickReveal.sweeping ? meta.trickReveal.winnerSeat : null;

  const summary = round?.summary;
  const isRoundOver = !sawaShow && (match.phase === 'round_over' || match.phase === 'match_over');
  const roundKey = `${match.roomId}-${round?.dealNumber}`;
  const [kabootSeen, setKabootSeen] = useState('');
  const showKaboot = isRoundOver && summary?.outcome === 'kaboot' && kabootSeen !== roundKey;
  useKabootPictures(round, teamOf(match.viewerSeat));

  const isRanked = meta.contest?.kind === 'ranked';
  const inMatch = match.phase !== 'waiting' && match.phase !== 'match_over';
  const countsAsDefeat = isRanked || (meta.quick && !meta.isSpectator);
  // Nobody else holds the match: it ends when I go
  const isAlone = Object.values(match.players).filter((p) => !p.isBot).length === 1;
  const handleLeave = () => (inMatch && !meta.isSpectator ? setOpen('leave') : onLeave());
  const showFromDrawer = (window: 'player') => {
    setShowChatDrawer(false);
    setOpen(window);
  };

  const handleShare = () => {
    navigator.clipboard?.writeText(match.roomId).catch(() => {});
    onNotify(t('تم نسخ كود الجلسة: {0}', match.roomId));
  };

  const isAway = meta.afkUntilBySeat[viewer] !== undefined && !meta.isSpectator;
  const tableControls = computeTableControlsState(match, {
    isSpectator: Boolean(meta.isSpectator),
    isAfkReplaced: isAway,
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
    setThrownCard(round?.myHand.find((c) => c.id === cardId) ?? null);
    hearOwnCard(cardId);
    void Promise.resolve(onPlayCard(cardId, { projectCounts, declareEkka })).then((res) => {
      if (res && !res.ok) setThrownCard(null);
    });
  };

  const handleToggleCatchPanel = () => {
    // `CatchButtons`: no invented catch-open sound when toggling the 3-button panel
    setCatchPanelOpen((prev) => !prev);
  };

  // Qayd dispatch (board sound fires on `qayd_review` entry)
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
      {match.phase === 'waiting' ? (
        <WaitingRoom
          match={match}
          meta={meta}
          connected={connected}
          inDiscord={inDiscord}
          muted={muted}
          unreadChatCount={unreadChatCount}
          said={said}
          onToggleMute={toggleMuted}
          onOpenChat={() => setShowChatDrawer(true)}
          onSettings={onSettings}
          onLeave={onLeave}
          onNotify={onNotify}
          onUpdateSettings={onUpdateSettings}
          onSetSeat={onSetSeat}
          onSwitchSeat={onSwitchSeat}
          onStart={onStartGame}
        />
      ) : (
        <ReferenceStage topbarHeight={(stage) => getStageRegion(stage).topbarHeight} fire={roundKey}>
          {(stage) => {
            const region = getStageRegion(stage);
            const seatOffset = (x: number, y: number) => ({
              x: (x - region.playgroundCenterX) / region.playgroundScale,
              y: (y - region.playgroundCenterY) / region.playgroundScale,
            });

            const pileOffset = (position: 'bottom' | 'top' | 'left' | 'right') => {
              const { x, y } = pilePoint(region, position);
              return seatOffset(x, y);
            };

            return (
              <div
                data-testid="game-reference-stage"
                data-layout-mode={stage.mode}
                data-calm={calm || undefined}
                data-pip-stage={stage.pip || undefined}
                data-over={(isRoundOver && !showKaboot) || undefined}
                className="kammelhom-stage relative w-full h-full overflow-x-visible overflow-y-clip"
              >
                {/* Unified compact topbar (both Desktop & Phone — no permanent sidebar) */}
                <div className="absolute top-0 left-0 z-40">
                  <TableTopbar
                    match={match}
                    contest={meta.contest}
                    width={region.canvasW}
                    height={region.topbarHeight}
                    connected={connected}
                    muted={muted}
                    unreadChatCount={unreadChatCount}
                    onToggleMute={toggleMuted}
                    onSettings={onSettings}
                    onOpenScoreboard={() => setShowScoreboard(true)}
                    onOpenDrawer={() => setShowChatDrawer(true)}
                    onLeave={handleLeave}
                  />
                </div>

                {/* Sadu rug, seen from straight above */}
                <Rug
                  className="absolute z-10"
                  style={{
                    left: region.playgroundCenterX - region.rugWidth / 2,
                    top: region.playgroundCenterY - region.rugHeight / 2,
                    width: region.rugWidth,
                    height: region.rugHeight,
                  }}
                />

                {/* My turn: the sun on the ground behind my cards, under everything that lies there */}
                <div
                  aria-hidden="true"
                  data-turn={activeTurnSeat === viewer}
                  className="turn-sun pointer-events-none absolute z-10"
                  style={{
                    left: region.playgroundCenterX,
                    top: handTop(region),
                    width: region.handWidth,
                    height: region.handCardH,
                    // Where the rug and the room's picture lie: the light goes around the things in it
                    '--rug-y': `${region.playgroundCenterY - handTop(region)}px`,
                    '--rug-end': `${region.playgroundCenterY + region.rugHeight / 2 - handTop(region)}px`,
                    '--room': Math.max(1, stage.containerWidth / (stage.mode === 'phone' ? 1360 : 2550) / stage.scale),
                  } as React.CSSProperties}
                />

                {/* What the seats keep from the sun */}
                <SeatShadow x={region.playgroundCenterX} y={region.topSeatTop + (SEAT_HEIGHT * region.seatScale) / 2} scale={region.seatScale} cards={cardsHeld(seatTop)} />
                <SeatShadow x={region.leftSeatLeft} y={region.sideSeatY} scale={region.seatScale} cards={cardsHeld(seatLeft)} />
                <SeatShadow x={region.rightSeatLeft} y={region.sideSeatY} scale={region.seatScale} cards={cardsHeld(seatRight)} />

                {/* TOP opponent seat (Partner — خويك) */}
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
                    cardCount={cardsHeld(seatTop)}
                    openCards={openHands && cardsHeld(seatTop) > 0 ? openHands[seatTop] : undefined}
                    onPress={onSeat && (() => onSeat(seatTop))}
                    callout={latestCalloutBySeat[seatTop]}
                    said={said[seatTop]}
                    wonTrick={trickWinner === seatTop}
                  />
                </div>

                {/* Left opponent seat */}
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
                    cardCount={cardsHeld(seatLeft)}
                    openCards={openHands && cardsHeld(seatLeft) > 0 ? openHands[seatLeft] : undefined}
                    onPress={onSeat && (() => onSeat(seatLeft))}
                    callout={latestCalloutBySeat[seatLeft]}
                    said={said[seatLeft]}
                    wonTrick={trickWinner === seatLeft}
                  />
                </div>

                {/* Right opponent seat */}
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
                    cardCount={cardsHeld(seatRight)}
                    openCards={openHands && cardsHeld(seatRight) > 0 ? openHands[seatRight] : undefined}
                    onPress={onSeat && (() => onSeat(seatRight))}
                    callout={latestCalloutBySeat[seatRight]}
                    said={said[seatRight]}
                    wonTrick={trickWinner === seatRight}
                  />
                </div>

                {/* Playground center (Dead-center over the Sadu Carpet) */}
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
                    cardW={region.cardW}
                    cardH={region.cardH}
                    seatOffsets={{
                      bottom: seatOffset(region.playgroundCenterX, region.canvasH - 130),
                      top: seatOffset(region.playgroundCenterX, region.topSeatTop + (SEAT_HEIGHT * region.seatScale) / 2),
                      left: seatOffset(region.leftSeatLeft, region.sideSeatY),
                      right: seatOffset(region.rightSeatLeft, region.sideSeatY),
                    }}
                    pileOffsets={{
                      bottom: pileOffset('bottom'),
                      top: pileOffset('top'),
                      left: pileOffset('left'),
                      right: pileOffset('right'),
                    }}
                    pileCardW={region.pileW}
                    won={lastWonRef.current}
                    trickReveal={meta.trickReveal}
                    sentCard={sentCard}
                    onTakeTrick={onTakeTrick}
                    getRelativePosition={getRelativePosition}
                  />
                </div>

                {!openHands && !meta.isSpectator && (
                  <FirstHint match={match} controls={tableControls} region={region} scale={stage.scale} busy={sentCard !== null} />
                )}

                {/* The viewer's card flies here, over the hand it leaves */}
                <div
                  data-air
                  className="absolute z-[31] flex items-center justify-center pointer-events-none"
                  style={{ left: region.playgroundCenterX, top: region.playgroundCenterY, width: 0, height: 0 }}
                />

                <WonPiles won={lastWonRef.current} region={region} getRelativePosition={getRelativePosition} />

                <ProjectThrows
                  match={match}
                  region={region}
                  trickOnTable={Boolean(meta.trickReveal)}
                  getRelativePosition={getRelativePosition}
                />

                {sawaShow && (
                  <SawaThrow
                    key={sawaShow.key}
                    show={sawaShow}
                    onPile={lastWonRef.current[partnerOf(sawaShow.caller)]}
                    viewerSeat={viewer}
                    region={region}
                    getRelativePosition={getRelativePosition}
                  />
                )}

                {/* Centered 1080-wide bottom dock + HAND + slim trays */}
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
                    sentCardId={sentCard?.id ?? null}
                    dockWidth={region.bottomPanelWidth}
                    handWidth={region.handWidth}
                    dockHeight={region.dockHeight}
                    handOverlap={region.handOverlap}
                    handCardW={region.handCardW}
                    handCardH={region.handCardH}
                    isMyTurn={activeTurnSeat === viewer}
                    wonTrick={trickWinner === viewer}
                    isSpectator={Boolean(meta.isSpectator)}
                    trickRevealActive={Boolean(meta.trickReveal)}
                    turnDeadlineAt={activeTurnSeat === viewer ? meta.turnDeadlineAt : null}
                    turnTotalSec={meta.turnTotalSec}
                    isAway={isAway}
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
                    mySaid={said[viewer]}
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

                {/* Dead-centered overlays & modals */}
                <ContractStamp match={match} region={region} getRelativePosition={getRelativePosition} />
                {([0, 1, 2, 3] as Seat[]).map((seat) => (
                  <SeatCheer
                    key={seat}
                    callout={latestCalloutBySeat[seat]}
                    position={getRelativePosition(seat)}
                    region={region}
                    trump={round?.trumpSuit ?? null}
                  />
                ))}

                <PipFit stage={stage}>
                <Leaving>
                  {showVsIntro && (
                    <VsIntroOverlay
                      match={match}
                      onComplete={() => setShowVsIntro(false)}
                    />
                  )}
                </Leaving>

                <Leaving>
                  {showKaboot && summary && (
                    <CelebrationOverlay
                      won={(teamOf(viewer) === 'us') === (summary.pointsUs > summary.pointsThem)}
                      onDone={() => setKabootSeen(roundKey)}
                    />
                  )}
                </Leaving>

                <Leaving>
                  {showScoreboard && (
                    <ScoreboardModal match={match} onClose={() => setShowScoreboard(false)} />
                  )}
                </Leaving>

                <Leaving>
                  {isAway && inMatch && (
                    <AfkModal onReturn={onReturnFromAfk} />
                  )}
                </Leaving>

                {/* `اكشف الورق` Qayd 2-Card Inspection & Verdict Modal */}
                <QaydInspectModal
                  match={match}
                  layoutMode={stage.mode}
                  onSubmitQayd={onSubmitQayd}
                  onCancelQayd={onCancelQayd}
                  onDismissVerdict={onDismissQaydVerdict}
                />

                <Leaving>
                  {isRoundOver && !showKaboot && (
                    <RoundSummaryModal
                      match={match}
                      contest={meta.contest}
                      // The one of a match I left can arrive during the next
                      rankedResult={meta.contest?.kind === 'ranked' && rankedResult?.matchId === meta.contest.matchId ? rankedResult : null}
                      onNextRound={onNextRound}
                      onRematch={onStartGame}
                      onLeave={onLeave}
                    />
                  )}
                </Leaving>
                </PipFit>
                {stage.pip && activeTurnSeat === viewer && !meta.isSpectator && <PipEdge deadlineAt={meta.turnDeadlineAt} />}
              </div>
            );
          }}
        </ReferenceStage>
      )}

      {/* Native 1:1 viewport Chat & Spectators Sliding Sheet (both Desktop & Phone) */}
      <PhoneChatSheet
        open={showChatDrawer}
        roomId={match.roomId}
        chat={meta.chat}
        players={match.players}
        me={meta.isSpectator ? undefined : viewer}
        spectators={meta.spectators}
        contest={meta.contest}
        emotesOnly={isRanked && inMatch}
        onShare={handleShare}
        onSendChat={onSendChat}
        onSendEmote={(id) => {
          onSendEmote(id);
          setShowChatDrawer(false);
        }}
        onSupport={onSupport && (() => {
          setShowChatDrawer(false);
          onSupport();
        })}
        onReportPlayer={onReportPlayer && !meta.isSpectator && (meta.contest || !isAlone) ? () => showFromDrawer('player') : undefined}
        onClose={() => setShowChatDrawer(false)}
      />

      {open === 'leave' && inMatch && <LeaveMatchDialog ranked={isRanked} defeat={countsAsDefeat} alone={isAlone} onLeave={onLeave} onStay={() => setOpen(null)} />}
      {open === 'player' && onReportPlayer && (
        <ReportPlayerDialog
          match={match}
          isContest={Boolean(meta.contest)}
          onReport={onReportPlayer}
          onNotify={onNotify}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
};
