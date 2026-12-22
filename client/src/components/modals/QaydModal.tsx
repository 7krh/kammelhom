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

interface QaydCatchTrayProps {
  match: ClientMatchView;
  open: boolean;
  layoutMode?: 'phone' | 'tablet';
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
        'animate-catch-slide w-full bg-[var(--night-600)]/95 border-2 border-white/20 rounded-t-[24px] rounded-b-[14px] px-4 py-3 shadow-[0_-8px_28px_rgba(0,0,0,0.45)] flex items-stretch justify-center gap-3 select-none',
        isVertical ? 'flex-col' : 'flex-row',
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
            'flex-1 rounded-2xl text-[30px] font-bold transition',
            isVertical ? 'h-[96px] w-full flex-none!' : 'h-[96px]',
            buttons.openCardsEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night opacity-45 cursor-not-allowed',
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
            'flex-1 rounded-2xl text-[30px] font-bold transition',
            isVertical ? 'h-[96px] w-full flex-none!' : 'h-[96px]',
            buttons.wrongSawaEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night opacity-45 cursor-not-allowed',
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
            'flex-1 rounded-2xl text-[30px] font-bold transition',
            isVertical ? 'h-[96px] w-full flex-none!' : 'h-[96px]',
            buttons.wrongEkkaEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night opacity-45 cursor-not-allowed',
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
        relPos === 'top' ? 'bg-amber-400' : 'bg-black/60'
      }`}
    />
    <span
      className={`absolute bottom-0 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full ${
        relPos === 'bottom' ? 'bg-amber-400' : 'bg-black/60'
      }`}
    />
    <span
      className={`absolute right-0 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full ${
        relPos === 'right' ? 'bg-amber-400' : 'bg-black/60'
      }`}
    />
    <span
      className={`absolute left-0 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full ${
        relPos === 'left' ? 'bg-amber-400' : 'bg-black/60'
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

interface QaydInspectModalProps {
  match: ClientMatchView;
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
 * - Handles BOTH `qayd_review` (live 2-card Pink+Green proof selection + 4 revealed hands)
 *   AND `qayd_verdict` (`نتيجة القيد: صحيح / خاطئ` + `إغلاق` -> `النشرة`).
 * - ZERO tutorial highlighting — all cards look identical so the player must identify
 *   the offending card (Pink) and proof card (Green) themselves!
 */
export const QaydInspectModal: React.FC<QaydInspectModalProps> = ({
  match,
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

  useEffect(() => {
    setViolationType('NO_FOLLOW_SUIT');
    setCheatCard(null);
    setProofCardId(null);
  }, [round?.qaydSession?.openedAt, match.phase]);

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
  // Picking Card 1 (Pink) + Card 2 (Green proof card) enables `قيدها`
  const needsProofCard = violationType !== 'CLOSED_HOKM_LEAD';
  const canSubmit =
    isAccuser &&
    cheatCard !== null &&
    (!needsProofCard || proofCardId !== null);

  const pinkCardId = isVerdict ? verdict?.offendingCardId : cheatCard?.cardId;
  const greenCardId = isVerdict ? verdict?.proofCardId : proofCardId;

  const handleCardInTrickClick = (trickIndex: number, play: TrickPlay) => {
    if (!isAccuser) return;
    if (teamOf(play.seat) === accuserTeam) return; // Can only accuse opponents

    // Card-pick click, only inside the detailed Qayd popup.
    soundEngine.playCatchCardClick();

    // Clicking the currently selected Pink offending card clears both selections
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

    // If Pink card is ALREADY selected and player clicks a LATER trick card by the SAME opponent -> pick as GREEN proof card!
    if (
      cheatCard &&
      needsProofCard &&
      play.seat === cheatCard.seat &&
      trickIndex > cheatCard.trickIndex
    ) {
      setProofCardId((prev) => (prev === play.card.id ? null : play.card.id));
      return;
    }

    // Otherwise select this play as Card 1 (PINK offending card) and reset Card 2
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

  const isSawaVerdictOnly = isVerdict && verdict?.violationType === 'WRONG_SAWA';

  return (
    <div
      data-testid="qayd-inspect-modal"
      data-qayd-mode={isVerdict ? 'verdict' : 'review'}
      className="absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/70 flex items-center justify-center p-6"
    >
      <div
        dir={dir()}
        className="animate-modal-in w-[880px] max-h-[90%] bg-[var(--night-600)] border-2 border-white/15 rounded-[30px] shadow-[0_28px_80px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden select-none"
      >
        {/* TOP HEADER BAR */}
        {isVerdict && verdict ? (
          /* Verdict Header */
          <div className="shrink-0 px-6 py-4 bg-[var(--night-800)] border-b border-white/10 grid grid-cols-2 gap-4 items-center">
            <div className="h-[74px] rounded-2xl bg-[var(--night-900)] border border-white/15 px-5 flex items-center justify-center text-[25px] font-bold text-slate-100">
              {verdict.violationType === 'WRONG_SAWA'
                ? t('تقييد سوا')
                : verdict.violationType
                  ? t('نوع القيد : {0}', t(VIOLATION_LABELS_AR[verdict.violationType]))
                  : t('نوع القيد :')}
            </div>
            <div
              data-testid="qayd-verdict-banner"
              className={[
                'h-[74px] rounded-2xl border border-white/25 shadow-lg flex items-center justify-center text-[27px] font-bold text-white',
                verdict.valid
                  ? 'bg-gradient-to-b from-[#8ce23a] to-[#4fa819]'
                  : 'bg-gradient-to-b from-[#ef6568] to-[#c93c42]',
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
          <div className="shrink-0 px-6 py-4 bg-[var(--night-800)] border-b border-white/10 flex flex-col gap-3">
            <div className="grid grid-cols-[0.85fr_1.15fr] gap-4 items-center">
              <div className="h-[68px] rounded-2xl bg-[var(--night-900)] border border-white/15 px-4 flex items-center justify-center text-[25px] font-bold text-slate-100">
                {isHokm ? t('نوع القيد') : t('نوع القيد : قاطع')}
              </div>
              <div
                data-testid="qayd-status-pill"
                className="h-[68px] rounded-2xl bg-[var(--night-900)] border border-white/15 px-4 flex items-center justify-center text-[23px] font-bold text-center"
              >
                {!isAccuser ? (
                  <span className="text-slate-200">{t('جاري فحص الأوراق...')}</span>
                ) : !cheatCard ? (
                  <span className="text-rose-400">{t('اختر الورقة التي تم الغش بها')}</span>
                ) : needsProofCard && !proofCardId ? (
                  <span className="text-emerald-400">
                    {t('اختر الورقة الدليل لـ')} {nameOf(match.players[cheatCard.seat])}
                  </span>
                ) : (
                  <span className="text-amber-300">{t('جاهز — اضغط «قيدها» بالأسفل')}</span>
                )}
              </div>
            </div>

            {/* Hokm 4 Official Qayd Type Tabs (`قاطع | ربع في الدبل | ما كبر بحكم | ما دق بحكم`) */}
            {isHokm && (
              <div
                data-testid="qayd-type-tabs"
                className="grid grid-cols-4 gap-2.5"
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
                        'h-[60px] rounded-2xl text-[22px] font-bold transition',
                        active
                          ? 'btn-sand text-slate-900 shadow-md cursor-pointer'
                          : 'btn-night text-slate-200 cursor-pointer',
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
          className="flex-1 min-h-0 overflow-y-auto px-6 py-4 flex flex-col gap-4"
        >
          {/* Played Tricks (`الأكلة 1..N`) — omitted ONLY on pure Sawa 4-hand verdict */}
          {!isSawaVerdictOnly &&
            tricksList.map((trick) => (
              <div
                key={trick.index}
                data-testid={`qayd-trick-${trick.index}`}
                className="shrink-0 rounded-2xl bg-[var(--night-900)] border border-white/12 overflow-hidden shadow-lg"
              >
                <div className="bg-gradient-to-b from-[var(--night-400)] to-[var(--night-500)] px-5 py-2 flex items-center justify-between border-b border-black/30">
                  <span className="text-[23px] font-bold text-white">
                    {t('الأكلة')} {trick.index + 1}
                  </span>
                  <span className="text-[18px] font-semibold text-slate-200/80">
                    {trick.plays.length} / 4
                  </span>
                </div>

                <div
                  dir="ltr"
                  className="px-4 py-3.5 flex items-center justify-center gap-3 flex-nowrap"
                >
                  {trick.plays.map((play, idx) => {
                    const isOpponentPlay = teamOf(play.seat) !== accuserTeam;
                    const isPink = pinkCardId === play.card.id;
                    const isGreen = greenCardId === play.card.id && !isPink;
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
                              isPink || isGreen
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
                            style={{ width: '170px', height: '252px' }}
                            className={[
                              'hover:!translate-y-0',
                              isPink
                                ? 'ring-4 ring-rose-500 rounded-[10px] shadow-[0_0_24px_rgba(244,63,94,0.85)]'
                                : isGreen
                                  ? 'ring-4 ring-emerald-400 rounded-[10px] shadow-[0_0_24px_rgba(52,211,153,0.85)]'
                                  : '',
                            ].join(' ')}
                          />
                          {/* Pink (cheating card) / Green (proof card) tint overlay */}
                          {isPink && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-[10px] bg-rose-500/35 z-20"
                            />
                          )}
                          {isGreen && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-[10px] bg-emerald-400/35 z-20"
                            />
                          )}
                        </div>
                        <span
                          dir={dir()}
                          className={[
                            'px-2.5 py-0.5 rounded-full text-[17px] font-bold max-w-[136px] truncate',
                            isPink
                              ? 'bg-rose-500 text-white'
                              : isGreen
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-white/10 text-slate-200',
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

          {/* 4-PLAYER REVEALED REMAINING HANDS GRID (2x2) */}
          <div className="shrink-0 border-t border-white/10 pt-4">
            <div
              data-testid="qayd-revealed-hands"
              className="grid grid-cols-2 gap-4"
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
                      'rounded-2xl bg-[var(--night-900)] border overflow-hidden shadow-lg',
                      isOffenderHand ? 'border-emerald-400/70' : 'border-white/12',
                    ].join(' ')}
                  >
                    <div className="bg-gradient-to-b from-[var(--night-400)] to-[var(--night-500)] px-4 py-2 flex items-center justify-between border-b border-black/30">
                      <span className="text-[21px] font-bold text-white truncate">
                        {nameOf(p)}
                      </span>
                      <SeatCompassDots relPos={rel} />
                    </div>

                    <div
                      dir="ltr"
                      className="p-3 grid grid-cols-3 gap-2 place-items-center min-h-[120px]"
                    >
                      {cards.length === 0 ? (
                        <div className="col-span-3 text-slate-500 text-[18px] font-semibold py-6">
                          {t('لا توجد أوراق متبقية')}
                        </div>
                      ) : (
                        cards.map((card) => {
                          const isGreen = greenCardId === card.id;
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
                                style={{ width: '118px', height: '174px' }}
                                className={[
                                  'hover:!translate-y-0',
                                  isGreen
                                    ? 'ring-4 ring-emerald-400 rounded-[9px] shadow-[0_0_20px_rgba(52,211,153,0.85)]'
                                    : '',
                                ].join(' ')}
                              />
                              {isGreen && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 rounded-[9px] bg-emerald-400/35 z-20"
                                />
                              )}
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
        <div className="shrink-0 px-6 py-4 bg-[var(--night-800)] border-t border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 bg-[var(--night-900)] border border-white/15 rounded-2xl px-5 py-2.5">
            {isReview && session && (
              <div className="relative w-[54px] h-[54px] rounded-full bg-black/75 flex items-center justify-center shrink-0">
                <CircularTimer
                  deadlineAt={session.deadlineAt}
                  totalSec={totalSec}
                  size={54}
                />
              </div>
            )}
            <div className="text-[23px] font-bold text-slate-100">
              {t('المقيد:')} <span className="text-amber-300">{accuserName}</span>
            </div>
          </div>

          {isVerdict ? (
            <button
              type="button"
              data-testid="qayd-close-btn"
              onClick={onDismissVerdict}
              className="btn-sand px-12 py-3.5 rounded-2xl text-[28px] font-bold cursor-pointer"
            >
              {t('إغلاق')}
            </button>
          ) : isAccuser ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                data-testid="qayd-no-cheat-btn"
                onClick={onCancelQayd}
                className="btn-night px-6 py-3.5 rounded-2xl text-[22px] font-bold cursor-pointer"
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
                  'px-12 py-3.5 rounded-2xl text-[28px] font-bold transition',
                  canSubmit
                    ? 'btn-sand cursor-pointer'
                    : 'btn-night opacity-45 cursor-not-allowed',
                ].join(' ')}
              >
                {t('قيدها')}
              </button>
            </div>
          ) : (
            <div className="text-[22px] font-semibold text-slate-300 px-4">
              {t('بانتظار قرار المقيد...')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const QaydModal = QaydCatchTray;
