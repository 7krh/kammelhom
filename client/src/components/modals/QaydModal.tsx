import React, { useEffect, useMemo, useState } from 'react';
import {
  Card,
  ClientMatchView,
  QaydClaim,
  Seat,
  TrickPlay,
  VIOLATION_LABELS_AR,
  ViolationType,
  teamOf,
} from '@kammelhom/engine';
import {
  CatchDispatchPayload,
  buildCatchPayload,
  computeCatchButtonsState,
} from '../../gameplay/qaydState';
import { soundEngine } from '../../audio/sounds';
import { PlayingCard } from '../cards/PlayingCard';
import { CircularTimer } from '../table/CircularTimer';
import { dir, nameOf, t } from '../../i18n';
import { LayoutMode } from '../../layout/stageAdapter';
import { useDialog } from './useDialog';

interface QaydCatchTrayProps {
  match: ClientMatchView;
  open: boolean;
  layoutMode?: LayoutMode;
  onCatchAction: (payload: CatchDispatchPayload) => void;
}

/**
 * Layer 1 — `CatchButtons` Catching Panel:
 * - Strictly 3 controls ONLY: Wrong Sawa (`سوا خطأ`), Wrong Ekka (`إكة خاطئة`), Open Cards (`اكشف الورق`).
 * - Phone: vertical layout; Tablet/Desktop: horizontal layout; 0.4s slide animation (`SlideAnimationHelper`).
 * - Zero offender picker, zero violation picker, zero slider input, zero proof selector, zero cancel/confirm.
 * - No sound on toggle/open (detailed board open sound plays strictly when `CheatingCatchPopup` opens).
 */
export const QaydCatchTray: React.FC<QaydCatchTrayProps> = ({
  match,
  open,
  layoutMode = 'tablet',
  onCatchAction,
}) => {
  if (!open || !match.round || match.settings.ruleMode !== 'qayd') return null;

  const buttons = computeCatchButtonsState(match);
  const isVertical = layoutMode === 'phone';

  return (
    <div
      dir={dir()}
      data-testid="qayd-catching-panel"
      data-orientation={isVertical ? 'vertical' : 'horizontal'}
      className={[
        'tray animate-catch-slide w-full px-4 pt-3 pb-5 flex items-stretch justify-center gap-3 select-none',
        isVertical ? 'flex-col gap-4!' : 'flex-row',
      ].join(' ')}
    >
      {/* 1. Open Cards (`اكشف الورق`) */}
      {buttons.openCardsVisible && (
        <button
          type="button"
          data-testid="catch-btn-open-cards"
          disabled={!buttons.openCardsEnabled}
          onClick={() => onCatchAction(buildCatchPayload('open_cards'))}
          className={[
            'flex-1 rounded-2xl text-[34px] font-bold',
            isVertical ? 'h-[96px] w-full flex-none!' : 'h-[96px]',
            buttons.openCardsEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night',
          ].join(' ')}
        >
          {t('اكشف الورق')}
        </button>
      )}

      {/* 2. Wrong Sawa (`سوا خطأ` — enabled ONLY when opponent called Sawa) */}
      {buttons.wrongSawaVisible && (
        <button
          type="button"
          data-testid="catch-btn-wrong-sawa"
          disabled={!buttons.wrongSawaEnabled}
          onClick={() => onCatchAction(buildCatchPayload('wrong_sawa'))}
          className={[
            'flex-1 rounded-2xl text-[34px] font-bold',
            isVertical ? 'h-[96px] w-full flex-none!' : 'h-[96px]',
            buttons.wrongSawaEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night',
          ].join(' ')}
        >
          {t('سوا خطأ')}
        </button>
      )}

      {/* 3. Wrong Ekka (`إكة خاطئة` — Hokm Free mode ONLY) */}
      {buttons.wrongEkkaVisible && (
        <button
          type="button"
          data-testid="catch-btn-wrong-ekka"
          disabled={!buttons.wrongEkkaEnabled}
          onClick={() => onCatchAction(buildCatchPayload('wrong_ekka'))}
          className={[
            'flex-1 rounded-2xl text-[34px] font-bold',
            isVertical ? 'h-[96px] w-full flex-none!' : 'h-[96px]',
            buttons.wrongEkkaEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night',
          ].join(' ')}
        >
          {t('إكة خاطئة')}
        </button>
      )}
    </div>
  );
};

/** 4-dot seat position compass matching 2x2 revealed hands grid */
const SeatCompassDots: React.FC<{ relPos: 'bottom' | 'right' | 'top' | 'left' }> = ({
  relPos,
}) => (
  <span className="relative inline-block w-7 h-7 shrink-0" aria-hidden="true">
    <span
      className={`absolute top-0 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full ${
        relPos === 'top' ? 'bg-[#eab43c]' : 'bg-white/25'
      }`}
    />
    <span
      className={`absolute bottom-0 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full ${
        relPos === 'bottom' ? 'bg-[#eab43c]' : 'bg-white/25'
      }`}
    />
    <span
      className={`absolute right-0 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full ${
        relPos === 'right' ? 'bg-[#eab43c]' : 'bg-white/25'
      }`}
    />
    <span
      className={`absolute left-0 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full ${
        relPos === 'left' ? 'bg-[#eab43c]' : 'bg-white/25'
      }`}
    />
  </span>
);

const HOKM_QAYD_TYPES: { type: ViolationType; label: string }[] = [
  { type: 'NO_FOLLOW_SUIT', label: 'قاطع' },
  { type: 'CLOSED_HOKM_LEAD', label: 'ربع في الدبل' },
  { type: 'NO_OVERTRUMP', label: 'ما كبر بحكم' },
  { type: 'NO_TRUMP_CUT', label: 'ما دق بحكم' },
];

const CARD_TILTS = [-4, -1.4, 1.4, 4];

/** Gold mark on the two cards a Qayd is about: the wrong card and the card that proves it. */
const PickedMark: React.FC<{ label: string }> = ({ label }) => (
  <span
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 z-50 flex items-end justify-center rounded-[10px] bg-[#eab43c]/30 pb-3"
  >
    <span dir={dir()} className="team-us rounded-full px-3 text-[25px] font-bold leading-[36px] shadow">
      {label}
    </span>
  </span>
);

interface QaydInspectModalProps {
  match: ClientMatchView;
  layoutMode: LayoutMode;
  onSubmitQayd: (claim: QaydClaim) => void;
  onCancelQayd: () => void;
  onDismissVerdict: () => void;
}

interface SelectedCheat {
  trickIndex: number;
  seat: Seat;
  cardId: string;
}

/**
 * Qayd Screen:
 * - Handles BOTH `qayd_review` (live 2-card selection + 4 revealed hands)
 *   AND `qayd_verdict` (`نتيجة القيد: صحيح / خاطئ` + `إغلاق` -> `النشرة`).
 * - ZERO tutorial highlighting — all cards look identical so the player must identify
 *   the offending card and proof card themselves!
 */
export const QaydInspectModal: React.FC<QaydInspectModalProps> = ({
  match,
  layoutMode,
  onSubmitQayd,
  onCancelQayd,
  onDismissVerdict,
}) => {
  const round = match.round;
  const isReview = match.phase === 'qayd_review' && Boolean(round?.qaydSession);
  const isVerdict = match.phase === 'qayd_verdict' && Boolean(round?.qaydResult);

  const [violationType, setViolationType] = useState<ViolationType>('NO_FOLLOW_SUIT');
  const [cheatCard, setCheatCard] = useState<SelectedCheat | null>(null);
  const [proofCardId, setProofCardId] = useState<string | null>(null);
  const dialog = useDialog(isReview || isVerdict, isVerdict ? onDismissVerdict : undefined);

  useEffect(() => {
    setViolationType('NO_FOLLOW_SUIT');
    setCheatCard(null);
    setProofCardId(null);
  }, [round?.qaydSession?.openedAt, match.phase]);

  // The marked card may be in a late trick, below the fold.
  useEffect(() => {
    if (isVerdict) dialog.ref.current?.querySelector('.card-queued')?.scrollIntoView({ block: 'center' });
  }, [isVerdict, dialog.ref]);

  const tricksList = useMemo(() => {
    if (!round) return [];
    const list: { index: number; plays: TrickPlay[] }[] = round.completedTricks.map((t) => ({
      index: t.index,
      plays: t.plays,
    }));
    if (round.currentTrick.length > 0) {
      list.push({
        index: round.currentTrickIndex,
        plays: round.currentTrick,
      });
    }
    return list;
  }, [round]);

  if ((!isReview && !isVerdict) || !round) return null;

  const isHokm = round.mode === 'hokm';
  const session = round.qaydSession;
  const verdict = round.qaydResult;

  const accuserSeat = isVerdict ? verdict!.accuserSeat : session!.accuserSeat;
  const isAccuser = isReview && accuserSeat === match.viewerSeat;
  const accuserTeam = teamOf(accuserSeat);
  const accuserName = nameOf(match.players[accuserSeat]);

  const viewer = match.viewerSeat;
  const seatBottom = viewer;
  const seatRight = ((viewer + 1) % 4) as Seat;
  const seatTop = ((viewer + 2) % 4) as Seat;
  const seatLeft = ((viewer + 3) % 4) as Seat;

  // Ordered seats for the 2x2 Revealed Hands Grid
  const handGridSeats: { seat: Seat; rel: 'bottom' | 'right' | 'top' | 'left' }[] = [
    { seat: seatRight, rel: 'right' },
    { seat: seatLeft, rel: 'left' },
    { seat: seatBottom, rel: 'bottom' },
    { seat: seatTop, rel: 'top' },
  ];

  // For `ربع في الدبل` (CLOSED_HOKM_LEAD), 1 offending card is enough; for `قاطع` / `ما كبر بحكم` / `ما دق بحكم`,
  // Picking Card 1 (offending) + Card 2 (proof) enables `قيدها`
  const needsProofCard = violationType !== 'CLOSED_HOKM_LEAD';
  const canSubmit =
    isAccuser &&
    cheatCard !== null &&
    (!needsProofCard || proofCardId !== null);

  const cheatCardId = isVerdict ? verdict?.offendingCardId : cheatCard?.cardId;
  const shownProofId = isVerdict ? verdict?.proofCardId : proofCardId;

  const handleCardInTrickClick = (trickIndex: number, play: TrickPlay) => {
    if (!isAccuser) return;
    if (teamOf(play.seat) === accuserTeam) return; // Can only accuse opponents

    // Card-pick click, only inside the detailed Qayd popup.
    soundEngine.playCatchCardClick();

    // Clicking the currently selected offending card clears both selections
    if (
      cheatCard &&
      cheatCard.trickIndex === trickIndex &&
      cheatCard.seat === play.seat &&
      cheatCard.cardId === play.card.id
    ) {
      setCheatCard(null);
      setProofCardId(null);
      return;
    }

    // If the offending card is ALREADY selected and player clicks a LATER trick card by the SAME opponent -> pick as proof card!
    if (
      cheatCard &&
      needsProofCard &&
      play.seat === cheatCard.seat &&
      trickIndex > cheatCard.trickIndex
    ) {
      setProofCardId((prev) => (prev === play.card.id ? null : play.card.id));
      return;
    }

    // Otherwise select this play as Card 1 (offending card) and reset Card 2
    setCheatCard({ trickIndex, seat: play.seat, cardId: play.card.id });
    setProofCardId(null);
  };

  const handleCardInRevealedHandClick = (seat: Seat, card: Card) => {
    if (!isAccuser || !cheatCard || !needsProofCard) return;
    if (seat !== cheatCard.seat) return; // Proof card must belong to the accused opponent!
    // Card-pick click.
    soundEngine.playCatchCardClick();
    setProofCardId((prev) => (prev === card.id ? null : card.id));
  };

  const handleSubmit = () => {
    if (!canSubmit || !cheatCard) return;
    onSubmitQayd({
      trickIndex: cheatCard.trickIndex,
      offenderSeat: cheatCard.seat,
      violationType,
      playedCardId: cheatCard.cardId,
      proofCardId: proofCardId ?? undefined,
    });
  };

  const totalSec = session
    ? Math.max(1, Math.round((session.deadlineAt - session.openedAt) / 1000) || 35)
    : 35;

  const isPhone = layoutMode === 'phone';
  const cardSize = isPhone ? { width: '176px', height: '261px' } : { width: '128px', height: '190px' };
  const isSawaVerdictOnly = isVerdict && verdict?.violationType === 'WRONG_SAWA';

  return (
    <div
      data-testid="qayd-inspect-modal"
      data-qayd-mode={isVerdict ? 'verdict' : 'review'}
      className="absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/70 flex items-center justify-center p-6 land:p-2"
    >
      <div
        {...dialog}
        aria-label={t('قيدها')}
        dir={dir()}
        className={`tray animate-modal-in ${isPhone ? 'w-[940px]' : 'w-[1300px]'} max-h-[92%] land:max-h-full flex flex-col overflow-hidden select-none outline-none`}
      >
        {/* TOP HEADER BAR */}
        {isVerdict && verdict ? (
          /* Verdict Header */
          <div className="shrink-0 px-6 py-4 land:py-2 bg-[var(--night-800)] border-b border-white/10 grid grid-cols-2 gap-4 items-center">
            <div className="min-h-[74px] rounded-2xl bg-[var(--night-900)] px-4 flex items-center justify-center text-center text-[29px] leading-tight font-bold">
              {verdict.violationType === 'WRONG_SAWA'
                ? t('تقييد سوا')
                : verdict.violationType
                  ? t('نوع القيد : {0}', t(VIOLATION_LABELS_AR[verdict.violationType]))
                  : t('نوع القيد :')}
            </div>
            <div
              data-testid="qayd-verdict-banner"
              className={[
                'min-h-[74px] rounded-2xl px-4 flex items-center justify-center text-center text-[31px] leading-tight font-bold',
                verdict.valid
                  ? 'team-us'
                  : 'bg-[#ead7b0] text-[var(--night-700)]',
              ].join(' ')}
            >
              {verdict.valid
                ? verdict.violationType === 'WRONG_SAWA'
                  ? t('قيد صحيح')
                  : t('نتيجة القيد: صحيح')
                : verdict.summaryAr.includes('لا يوجد غش')
                  ? t('لا يوجد غش')
                  : t('نتيجة القيد: خاطئ')}
            </div>
          </div>
        ) : (
          /* Live Inspection Header */
          <div className="shrink-0 px-6 py-4 land:py-2 bg-[var(--night-800)] border-b border-white/10 flex flex-col gap-3 land:gap-2">
            <div className="grid grid-cols-[0.85fr_1.15fr] gap-4 items-center">
              <div className="min-h-[72px] rounded-2xl bg-[var(--night-900)] px-3 flex items-center justify-center text-center text-[28px] leading-tight font-bold">
                {isHokm ? t('نوع القيد') : t('نوع القيد : قاطع')}
              </div>
              <div
                data-testid="qayd-status-pill"
                className="min-h-[72px] rounded-2xl bg-[var(--night-900)] px-3 flex items-center justify-center text-[29px] leading-tight font-bold text-center"
              >
                {!isAccuser ? (
                  <span>{t('جاري فحص الأوراق...')}</span>
                ) : !cheatCard ? (
                  <span className="text-[#ffd56b]">{t('اختر الورقة التي تم الغش بها')}</span>
                ) : needsProofCard && !proofCardId ? (
                  <span className="text-[#ffd56b]">
                    {t('اختر الورقة الدليل لـ')} {nameOf(match.players[cheatCard.seat])}
                  </span>
                ) : (
                  <span className="text-[#ffd56b]">{t('جاهز — اضغط «قيدها» بالأسفل')}</span>
                )}
              </div>
            </div>

            {/* Hokm 4 Official Qayd Type Tabs (`قاطع | ربع في الدبل | ما كبر بحكم | ما دق بحكم`) */}
            {isHokm && (
              <div
                data-testid="qayd-type-tabs"
                className={`grid ${isPhone ? 'grid-cols-2' : 'grid-cols-4'} gap-x-3 gap-y-3.5 pb-1.5`}
              >
                {HOKM_QAYD_TYPES.map((item) => {
                  const active = violationType === item.type;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      disabled={!isAccuser}
                      data-testid={`qayd-type-${item.type}`}
                      onClick={() => {
                        if (!isAccuser) return;
                        setViolationType(item.type);
                        setProofCardId(null);
                      }}
                      className={[
                        'h-[68px] land:h-[84px] rounded-2xl text-[28px] font-bold whitespace-nowrap',
                        active
                          ? 'btn-gold cursor-pointer'
                          : 'btn-sand cursor-pointer',
                      ].join(' ')}
                    >
                      {t(item.label)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SCROLLABLE BODY: PLAYED TRICKS + 4-PLAYER REVEALED HANDS GRID */}
        <div
          data-testid="qayd-tricks-list"
          className="flex-1 min-h-0 overflow-y-auto px-6 py-4 land:py-2 flex flex-col gap-4 land:gap-3"
        >
          {/* Played Tricks (`الأكلة 1..N`) — omitted ONLY on pure Sawa 4-hand verdict */}
          {!isSawaVerdictOnly && (
            <div className={`grid shrink-0 gap-4 ${isPhone ? '' : 'grid-cols-2'}`}>
            {tricksList.map((trick) => (
              <div
                key={trick.index}
                data-testid={`qayd-trick-${trick.index}`}
                className="rounded-2xl bg-[var(--night-900)] overflow-hidden"
              >
                <div className="bg-[var(--night-500)] px-5 py-1 text-[28px] font-bold">
                  {t('الأكلة')} {trick.index + 1}
                </div>

                <div
                  dir="ltr"
                  className="px-4 py-3.5 flex items-center justify-center gap-3 flex-nowrap"
                >
                  {trick.plays.map((play, idx) => {
                    const isOpponentPlay = teamOf(play.seat) !== accuserTeam;
                    const isCheat = cheatCardId === play.card.id;
                    const isProof = shownProofId === play.card.id && !isCheat;
                    const canClick = isAccuser && isOpponentPlay;
                    const tilt = CARD_TILTS[idx % CARD_TILTS.length];
                    const playerName = nameOf(match.players[play.seat]);

                    return (
                      <div
                        key={`${trick.index}-${play.seat}-${play.card.id}`}
                        className="flex flex-col items-center gap-1.5"
                      >
                        <div
                          style={{
                            transform:
                              isCheat || isProof
                                ? 'translateY(-8px) scale(1.05)'
                                : `rotate(${tilt}deg)`,
                          }}
                          className="relative transition-transform duration-150 rounded-[10px]"
                        >
                          <PlayingCard
                            card={play.card}
                            selectable={canClick}
                            onClick={
                              canClick
                                ? () => handleCardInTrickClick(trick.index, play)
                                : undefined
                            }
                            style={cardSize}
                            className={`hover:!translate-y-0 ${isCheat || isProof ? 'card-queued' : ''}`}
                          />
                          {isCheat && <PickedMark label={t('الغش')} />}
                          {isProof && <PickedMark label={t('الدليل')} />}
                        </div>
                        <span
                          dir={dir()}
                          className={[
                            'px-3 rounded-full text-[26px] font-bold max-w-[176px] truncate',
                            isCheat || isProof
                              ? 'team-us'
                              : 'bg-[var(--night-600)]',
                          ].join(' ')}
                        >
                          {playerName}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            </div>
          )}

          {/* 4-PLAYER REVEALED REMAINING HANDS GRID (2x2) */}
          <div className="shrink-0">
            <div
              data-testid="qayd-revealed-hands"
              className={`grid ${isPhone ? 'grid-cols-2' : 'grid-cols-4'} gap-4`}
            >
              {handGridSeats.map(({ seat, rel }) => {
                const p = match.players[seat];
                const cards = round.revealedHands[seat] ?? [];
                const isOffenderHand =
                  isAccuser &&
                  cheatCard !== null &&
                  needsProofCard &&
                  seat === cheatCard.seat;

                return (
                  <div
                    key={seat}
                    data-testid={`qayd-hand-seat-${seat}`}
                    className={[
                      'rounded-2xl bg-[var(--night-900)] border-2 overflow-hidden',
                      isOffenderHand ? 'border-[#eab43c]' : 'border-transparent',
                    ].join(' ')}
                  >
                    <div className="bg-[var(--night-500)] px-4 py-1 flex items-center justify-between">
                      <span className="text-[28px] font-bold truncate">
                        {nameOf(p)}
                      </span>
                      <SeatCompassDots relPos={rel} />
                    </div>

                    <div
                      dir="ltr"
                      className="p-3 grid grid-cols-3 gap-2 place-items-center min-h-[120px]"
                    >
                      {cards.length === 0 ? (
                        <div className="col-span-3 text-[26px] font-semibold text-center py-6">
                          {t('لا توجد أوراق متبقية')}
                        </div>
                      ) : (
                        cards.map((card) => {
                          const isProof = shownProofId === card.id;
                          return (
                            <div
                              key={card.id}
                              className="relative transition-transform duration-150 rounded-[9px]"
                            >
                              <PlayingCard
                                card={card}
                                selectable={isOffenderHand}
                                onClick={
                                  isOffenderHand
                                    ? () => handleCardInRevealedHandClick(seat, card)
                                    : undefined
                                }
                                style={isPhone ? { width: '126px', height: '187px' } : { width: '86px', height: '128px' }}
                                className={`hover:!translate-y-0 ${isProof ? 'card-queued' : ''}`}
                              />
                              {isProof && <PickedMark label={t('الدليل')} />}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* BOTTOM FOOTER BAR */}
        <div className="shrink-0 px-6 py-4 land:pt-2 land:pb-3 bg-[var(--night-800)] border-t border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {isReview && session && (
              <div className="relative w-[72px] h-[72px] rounded-full bg-black/75 flex items-center justify-center shrink-0">
                <CircularTimer
                  deadlineAt={session.deadlineAt}
                  totalSec={totalSec}
                  size={72}
                />
              </div>
            )}
            <div className="text-[29px] font-bold truncate">
              {t('المقيد:')} <span className="text-[#ffd56b]">{accuserName}</span>
            </div>
          </div>

          {isVerdict ? (
            <button
              type="button"
              data-testid="qayd-close-btn"
              onClick={onDismissVerdict}
              className="btn-gold px-14 py-3.5 land:h-[100px] rounded-2xl text-[34px] font-bold cursor-pointer"
            >
              {t('إغلاق')}
            </button>
          ) : isAccuser ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                data-testid="qayd-no-cheat-btn"
                onClick={onCancelQayd}
                className="btn-sand px-6 py-3.5 land:h-[100px] rounded-2xl text-[30px] font-bold whitespace-nowrap cursor-pointer"
                title={t('إنهاء القيد بدون مخالفة')}
              >
                {t('لا يوجد غش')}
              </button>
              <button
                type="button"
                data-testid="qayd-confirm-btn"
                disabled={!canSubmit}
                onClick={handleSubmit}
                className={[
                  'px-11 py-3.5 land:h-[100px] rounded-2xl text-[34px] font-bold',
                  canSubmit
                    ? 'btn-gold cursor-pointer'
                    : 'btn-night',
                ].join(' ')}
              >
                {t('قيدها')}
              </button>
            </div>
          ) : (
            <div className="text-[28px] font-semibold px-2">
              {t('بانتظار قرار المقيد...')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const QaydModal = QaydCatchTray;
