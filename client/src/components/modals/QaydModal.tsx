import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Card,
  ClientMatchView,
  QaydClaim,
  SUIT_SYMBOLS,
  Seat,
  TrickPlay,
  ViolationType,
  teamOf,
} from '@kammelhom/engine';
import {
  CatchDispatchPayload,
  buildCatchPayload,
  computeCatchButtonsState,
} from '../../gameplay/qaydState';
import { soundEngine } from '../../audio/sounds';
import { PlayingCard, lampOn } from '../cards/PlayingCard';
import { PlayingCardFace } from '../cards/PlayingCardFace';
import { CircularTimer } from '../table/CircularTimer';
import { isCalm } from '../../animations/useMotion';
import { measureThenMove } from '../../animations/cardMotion';
import { dir, nameOf, t } from '../../i18n';
import { LayoutMode } from '../../layout/stageAdapter';
import { Leaving } from './Leaving';
import { useDialog } from './useDialog';

interface QaydCatchTrayProps {
  match: ClientMatchView;
  open: boolean;
  onCatchAction: (payload: CatchDispatchPayload) => void;
}

/**
 * Layer 1 — `CatchButtons` Catching Panel:
 * - 3 Controls only: Wrong Sawa (`سوا خطأ`), Wrong Ekka (`إكة خاطئة`), Open Cards (`اكشف الورق`).
 * - One row on the shelf behind the dock.
 * - Zero offender picker, zero violation picker, zero slider input, zero proof selector.
 * - Opening the cards asks once, because it cannot be taken back.
 * - No sound on toggle/open (detailed board open sound plays when the inspection opens).
 */
export const QaydCatchTray: React.FC<QaydCatchTrayProps> = ({
  match,
  open,
  onCatchAction,
}) => {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!open) setAsking(false);
  }, [open]);
  if (!open || !match.round || match.settings.ruleMode !== 'qayd') return null;

  const buttons = computeCatchButtonsState(match);

  if (asking && buttons.openCardsEnabled) {
    return (
      <div dir={dir()} data-testid="qayd-catching-panel" className="w-full flex items-stretch gap-3 select-none">
        <p role="alert" className="ps-5 flex-[1.7_1_0] self-center text-[28px] leading-tight font-bold text-[#f8ebcf]">
          {t('إذا كشفت وما طلع غش، الجولة لهم')}
        </p>
        <button type="button" data-testid="catch-btn-open-yes" onClick={() => onCatchAction(buildCatchPayload('open_cards'))} className="shelf-button btn-sand cursor-pointer">
          {t('اكشف')}
        </button>
        <button type="button" onClick={() => setAsking(false)} className="shelf-button btn-night cursor-pointer">
          {t('رجوع')}
        </button>
      </div>
    );
  }

  return (
    <div
      dir={dir()}
      data-testid="qayd-catching-panel"
      className="w-full flex items-stretch gap-3 select-none"
    >
      {/* 1. Open Cards (`اكشف الورق`) */}
      {buttons.openCardsVisible && (
        <button
          type="button"
          data-testid="catch-btn-open-cards"
          disabled={!buttons.openCardsEnabled}
          onClick={() => setAsking(true)}
          className={[
            'shelf-button',
            buttons.openCardsEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night',
          ].join(' ')}
        >
          {t('اكشف الورق')}
        </button>
      )}

      {/* 2. Wrong Sawa (`سوا خطأ` — enabled only when opponent called Sawa) */}
      {buttons.wrongSawaVisible && (
        <button
          type="button"
          data-testid="catch-btn-wrong-sawa"
          disabled={!buttons.wrongSawaEnabled}
          onClick={() => onCatchAction(buildCatchPayload('wrong_sawa'))}
          className={[
            'shelf-button',
            buttons.wrongSawaEnabled
              ? 'btn-sand cursor-pointer'
              : 'btn-night',
          ].join(' ')}
        >
          {t('سوا خطأ')}
        </button>
      )}

      {/* 3. Wrong Ekka (`إكة خاطئة` — Hokm Free mode only) */}
      {buttons.wrongEkkaVisible && (
        <button
          type="button"
          data-testid="catch-btn-wrong-ekka"
          disabled={!buttons.wrongEkkaEnabled}
          onClick={() => onCatchAction(buildCatchPayload('wrong_ekka'))}
          className={[
            'shelf-button',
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

const HOKM_QAYD_TYPES: { type: ViolationType; label: string; meaning: string }[] = [
  { type: 'NO_FOLLOW_SUIT', label: 'قاطع', meaning: 'كان معه نفس النوع وما لعبه' },
  { type: 'CLOSED_HOKM_LEAD', label: 'ربع في الدبل', meaning: 'بدأ بالحكم والدبل مقفول' },
  { type: 'NO_OVERTRUMP', label: 'ما كبر بحكم', meaning: 'كان معه حكم أكبر وما لعبه' },
  { type: 'NO_TRUMP_CUT', label: 'ما دق بحكم', meaning: 'ما عنده النوع، ومعه حكم وما لعبه' },
];

const CARD_TILTS = [-4, -1.4, 1.4, 4];

/** Marks the two cards a Qayd is about: the wrong card in red, the card that proves it in gold. */
const PickedMark: React.FC<{ proof?: boolean }> = ({ proof = false }) => (
  <span
    data-picked
    aria-hidden="true"
    className="qayd-mark scroll-my-4 pointer-events-none absolute -inset-1 z-50 flex items-end rounded-[12px] border-6 border-[var(--line)]"
  >
    <span
      dir={dir()}
      className={`qayd-tag w-full border-t-4 border-[var(--line)] text-center text-[27px] font-bold leading-[44px] ${proof ? 'team-us' : 'bg-[var(--accent)] text-white'}`}
    >
      {proof ? t('الدليل') : t('الغلط')}
    </span>
  </span>
);

/** The picked card in its pocket. A copy flies up from the card that was pressed, and drops in behind the edge of the pocket. */
const PocketCard: React.FC<{ card: Card }> = ({ card }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const rest = ref.current!;
    const tray = rest.closest<HTMLElement>('.tray');
    const from = tray?.querySelector<HTMLElement>(`[data-card="${card.id}"]`);
    if (!tray || !from || isCalm()) return;
    const copy = rest.cloneNode(true) as HTMLElement;
    copy.className = 'qayd-flight';
    const callOff = measureThenMove(() => {
      const all = tray.getBoundingClientRect();
      const start = from.getBoundingClientRect();
      const pocket = rest.parentElement!.getBoundingClientRect();
      const k = all.width / tray.offsetWidth;
      const left = (pocket.left - all.left) / k - tray.clientLeft + rest.offsetLeft;
      const top = (pocket.top - all.top) / k - tray.clientTop + rest.offsetTop;
      const x = (start.left + start.width / 2 - all.left) / k - tray.clientLeft - left - rest.offsetWidth / 2;
      const y = (start.top + start.height / 2 - all.top) / k - tray.clientTop - top - rest.offsetHeight / 2;
      return () => {
        Object.assign(copy.style, { left: `${left}px`, top: `${top}px`, width: `${rest.offsetWidth}px`, height: `${rest.offsetHeight}px` });
        tray.append(copy);
        const over = 'translate(0, -50px) rotate(-4deg)';
        copy.animate(
          [
            { transform: `translate(${x}px, ${y}px) scale(${from.offsetWidth / rest.offsetWidth})`, opacity: 0, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' },
            { opacity: 1, offset: 0.15 },
            { transform: over, opacity: 1, offset: 0.94 },
            { transform: over, opacity: 1 },
          ],
          { duration: 246, fill: 'both' },
        ).onfinish = () => copy.remove();
      };
    });
    return () => {
      callOff();
      copy.remove();
    };
  }, [card.id]);
  return (
    <span ref={ref} className="qayd-pocket-card">
      <PlayingCardFace card={card} />
    </span>
  );
};

/** One of the things to pick, in order. A picked card stands in the pocket. Pressing one already picked goes back to it. */
const QaydStep: React.FC<{
  n: number;
  label: string;
  /** What was picked, in words */
  value?: string | null;
  /** This step picks a card */
  pocket?: boolean;
  card?: Card;
  current: boolean;
  onClick: () => void;
}> = ({ n, label, value, pocket = false, card, current, onClick }) => {
  const done = Boolean(value || card);
  return (
    <button
      type="button"
      disabled={!done}
      aria-current={current ? 'step' : undefined}
      data-done={done || undefined}
      onClick={onClick}
      className={`qayd-step ${done ? 'cursor-pointer' : ''}`}
    >
      <span className="qayd-step-words">
        <span className="qayd-step-n">
          {done ? (
            <svg viewBox="0 0 24 24" className="h-[70%] w-[70%]" fill="none" stroke="currentColor" strokeWidth={4} aria-hidden="true">
              <path d="M5 13l5 5 9-11" />
            </svg>
          ) : (
            n
          )}
        </span>
        <span>{label}</span>
        {value && <span className="qayd-step-value">{value}</span>}
      </span>
      {pocket && !value && (
        <span dir="ltr" className="qayd-pocket">
          {card && <PocketCard key={card.id} card={card} />}
        </span>
      )}
    </button>
  );
};

/** What to do now. The sign of a suit in it is drawn large, in its own colour. */
const Instruction: React.FC<{ text: string }> = ({ text }) => (
  <span>
    {text.split(/([♠♥♦♣])/).map((part, i) =>
      i % 2 ? (
        <span key={i} className={`mx-1 text-[1.4em] leading-[0] align-[-0.08em] ${part === '♥' || part === '♦' ? 'text-[#b01e17]' : ''}`}>
          {part}
        </span>
      ) : (
        part
      ),
    )}
  </span>
);

/** 0 when the window opens, then 1 and 2: one more after every paint. */
function useOpeningStep(open: boolean): number {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!open) return setStep(0);
    if (step >= 2) return;
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => setStep(step + 1));
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [open, step]);
  return step;
}

/** Keeps the place of a card. All cards at once would hold a slow phone up while the window opens. */
const CardPlace: React.FC<{ size: React.CSSProperties }> = ({ size }) => (
  <div style={size} className="rounded-[10px] bg-[#f8ebcf]" />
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
 * - Handles both `qayd_review` (live 2-card selection + 4 revealed hands)
 *   And `qayd_verdict` (`نتيجة القيد: صحيح / خاطئ` + `إغلاق` -> `النشرة`).
 * - No highlighting — all cards look identical so the player must identify
 *   the offending card and proof card themselves
 */
const QaydWindow: React.FC<QaydInspectModalProps> = ({
  match,
  layoutMode,
  onSubmitQayd,
  onCancelQayd,
  onDismissVerdict,
}) => {
  const round = match.round;
  const isReview = match.phase === 'qayd_review' && Boolean(round?.qaydSession);
  const isVerdict = match.phase === 'qayd_verdict' && Boolean(round?.qaydResult);

  // In Sun the only way to cheat is not following suit. In Hokm the player says which it was.
  const firstType = round?.mode === 'hokm' ? null : 'NO_FOLLOW_SUIT';
  const [violationType, setViolationType] = useState<ViolationType | null>(firstType);
  const [cheatCard, setCheatCard] = useState<SelectedCheat | null>(null);
  const [proofCardId, setProofCardId] = useState<string | null>(null);
  const dialog = useDialog(isReview || isVerdict, isVerdict ? onDismissVerdict : undefined);
  const openingStep = useOpeningStep((isReview || isVerdict) && Boolean(round));

  useEffect(() => {
    setViolationType(firstType);
    setCheatCard(null);
    setProofCardId(null);
  }, [round?.qaydSession?.openedAt, match.phase]);

  // The marked card may be in a late trick, below the fold.
  useEffect(() => {
    if (!isVerdict) return;
    const marks = [...(dialog.ref.current?.querySelectorAll('[data-picked]') ?? [])];
    // First the proof, if there is one, then the wrong card: both are seen where there is room for both
    for (const mark of marks.reverse()) mark.scrollIntoView({ block: marks.length > 1 ? 'nearest' : 'center' });
  }, [isVerdict, dialog.ref]);

  // Bring what the next step is about into view: the wrong card, then the hand that may hold the proof.
  const offender = cheatCard && violationType && violationType !== 'CLOSED_HOKM_LEAD' ? cheatCard.seat : null;
  useEffect(() => {
    if (!cheatCard) return;
    dialog.ref.current
      ?.querySelector(offender === null ? '[data-picked]' : `[data-testid="qayd-hand-seat-${offender}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [cheatCard, offender, dialog.ref]);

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
  // Picking Card 1 (offending) + Card 2 (proof) enables `قيد`
  const needsProofCard = violationType !== 'CLOSED_HOKM_LEAD';
  const canSubmit =
    isAccuser &&
    cheatCard !== null &&
    violationType !== null &&
    (!needsProofCard || proofCardId !== null);

  const step = !cheatCard
    ? 'card'
    : !violationType
      ? 'type'
      : needsProofCard && !proofCardId
        ? 'proof'
        : 'ready';

  const allCards = [...tricksList.flatMap((trick) => trick.plays.map((p) => p.card)), ...Object.values(round.revealedHands).flat()];
  const pickedCard = allCards.find((c) => c.id === cheatCard?.cardId);
  const pickedProof = allCards.find((c) => c.id === proofCardId);
  const pickingProof = cheatCard !== null && violationType !== null && needsProofCard;

  const instruction = () => {
    if (step === 'card') return t('اضغط الورقة الغلط من ورق الخصم');
    if (step === 'type') return t('وش المخالفة؟');
    if (step === 'ready') return t('جاهز — اضغط «قيد» بالأسفل');
    const name = nameOf(match.players[cheatCard!.seat]);
    if (violationType === 'NO_OVERTRUMP') return t('اضغط حكم أكبر كان مع {0}', name);
    if (violationType === 'NO_TRUMP_CUT') return t('اضغط ورقة حكم كانت مع {0}', name);
    const led = tricksList.find((trick) => trick.index === cheatCard!.trickIndex)!.plays[0].card.suit;
    return t('اضغط ورقة {0} كانت مع {1}', SUIT_SYMBOLS[led], name);
  };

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

    if (pickingProof) {
      setProofCardId((prev) => (prev === play.card.id ? null : play.card.id));
      return;
    }

    // Otherwise select this play as Card 1 (offending card) and reset Card 2
    setCheatCard({ trickIndex, seat: play.seat, cardId: play.card.id });
    setProofCardId(null);
  };

  const handleCardInRevealedHandClick = (seat: Seat, card: Card) => {
    if (!isAccuser || !pickingProof || seat !== cheatCard.seat) return; // Proof card must belong to the accused opponent
    // Card-pick click.
    soundEngine.playCatchCardClick();
    setProofCardId((prev) => (prev === card.id ? null : card.id));
  };

  const handleSubmit = () => {
    if (!canSubmit || !cheatCard || !violationType) return;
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
  const handCardSize = isPhone ? { width: '126px', height: '187px' } : { width: '86px', height: '128px' };
  const isMarked = (cards: Card[]) => cards.some((c) => c.id === cheatCardId || c.id === shownProofId);
  /** At the answer, everything but the two cards it is about lies in the shade: a whole row at once where it can. */
  const inShade = (cards: Card[]) => (isVerdict && cheatCardId && !isMarked(cards) ? 'qayd-shade' : '');
  const isSawaVerdictOnly = isVerdict && verdict?.violationType === 'WRONG_SAWA';

  return (
    <div
      data-testid="qayd-inspect-modal"
      data-qayd-mode={isVerdict ? 'verdict' : 'review'}
      data-answer={isVerdict ? (verdict!.valid ? 'right' : 'wrong') : undefined}
      className="qayd-scene absolute inset-y-0 -inset-x-[2000px] z-50 flex items-center justify-center p-6 land:p-2"
    >
      <div
        {...dialog}
        aria-label={t('قيد')}
        dir={dir()}
        className={`tray ${isPhone ? 'w-[940px]' : 'w-[1300px]'} max-h-[92%] land:max-h-full flex flex-col overflow-hidden select-none outline-none`}
      >
        {isVerdict && verdict ? (
          <div
            data-testid="qayd-verdict-banner"
            className={`qayd-answer shrink-0 px-6 py-4 land:py-2 border-b-4 border-[var(--line)] text-center font-bold ${
              verdict.valid ? 'team-us' : 'bg-[#e3d0a6] text-[var(--night-700)]'
            }`}
          >
            <div className="flex items-center justify-center gap-3 text-[44px] leading-tight">
              <span className="qayd-seal" aria-hidden="true" />
              {verdict.valid ? t('قيد صحيح') : t('قيد خاطئ')}
            </div>
            <div className="mt-1 text-[30px] leading-snug">{t(verdict.summaryAr)}</div>
          </div>
        ) : (
          <div className="shrink-0 px-6 py-4 land:py-2 bg-[var(--night-800)] border-b-4 border-[var(--line)] flex flex-col gap-2 land:grid land:grid-cols-2 land:items-center land:gap-5">
            {isAccuser && (
              <div className={`grid gap-3 ${isHokm ? 'grid-cols-3 land:grid-cols-[1.45fr_1fr_1fr]' : 'grid-cols-2'}`}>
                <QaydStep
                  n={1}
                  label={t('الورقة الغلط')}
                  pocket
                  card={pickedCard}
                  current={step === 'card'}
                  onClick={() => {
                    setCheatCard(null);
                    setProofCardId(null);
                  }}
                />
                {isHokm && (
                  <QaydStep
                    n={2}
                    label={t('المخالفة')}
                    value={violationType && t(HOKM_QAYD_TYPES.find((h) => h.type === violationType)!.label)}
                    current={step === 'type'}
                    onClick={() => {
                      setViolationType(null);
                      setProofCardId(null);
                    }}
                  />
                )}
                <QaydStep
                  n={isHokm ? 3 : 2}
                  label={t('الدليل')}
                  pocket
                  value={needsProofCard ? null : t('بدون')}
                  card={pickedProof}
                  current={step === 'proof'}
                  onClick={() => setProofCardId(null)}
                />
              </div>
            )}
            <div
              data-testid="qayd-status-pill"
              role="status"
              data-now={isAccuser && step !== 'ready' ? step : undefined}
              className="qayd-say min-h-[56px] flex items-center justify-center text-center text-[34px] leading-tight font-bold text-[#ffd56b]"
            >
              {isAccuser ? <Instruction key={step} text={instruction()} /> : t('جاري فحص الأوراق...')}
            </div>
          </div>
        )}

        {/* Scrollable body: played tricks, then the cards left in each hand */}
        <div
          data-testid="qayd-tricks-list"
          data-proof={(isAccuser && pickingProof) || undefined}
          className="flex-1 min-h-0 overflow-y-auto px-6 py-4 land:py-2 flex flex-col gap-4 land:gap-3"
        >
          {/* Played Tricks (`الأكلة 1..N`) — omitted only on pure Sawa 4-hand verdict */}
          {!isSawaVerdictOnly && (
            <div className={`grid shrink-0 gap-4 ${isPhone ? '' : 'grid-cols-2'}`}>
            {tricksList.map((trick) => (
              <div
                key={trick.index}
                data-testid={`qayd-trick-${trick.index}`}
                data-off={(isAccuser && pickingProof && !trick.plays.some((p) => p.card.id === cheatCardId)) || undefined}
                className="qayd-well rounded-2xl border-4 border-[var(--line)] bg-[var(--night-800)] overflow-hidden"
              >
                <div className="qayd-row-name bg-[var(--night-500)] px-5 py-1 text-[28px] font-bold">
                  {t('الأكلة')} {trick.index + 1}
                </div>

                <div
                  dir="ltr"
                  className={`px-4 py-3.5 flex items-center justify-center gap-3 flex-nowrap ${inShade(trick.plays.map((p) => p.card))}`}
                >
                  {trick.plays.map((play, idx) => {
                    const isOpponentPlay = teamOf(play.seat) !== accuserTeam;
                    const isCheat = cheatCardId === play.card.id;
                    const isProof = shownProofId === play.card.id && !isCheat;
                    const canClick =
                      isAccuser &&
                      isOpponentPlay &&
                      (!pickingProof ||
                        isCheat ||
                        (play.seat === cheatCard.seat && trick.index > cheatCard.trickIndex));
                    const tilt = CARD_TILTS[idx % CARD_TILTS.length];
                    const playerName = nameOf(match.players[play.seat]);

                    return (
                      <div
                        key={`${trick.index}-${play.seat}-${play.card.id}`}
                        className="flex flex-col items-center gap-1.5"
                      >
                        <div
                          data-card={play.card.id}
                          style={{
                            ...lampOn(isCheat || isProof ? 0 : tilt),
                            transform:
                              isCheat || isProof
                                ? 'translateY(-8px) scale(1.05)'
                                : `rotate(${tilt}deg)`,
                          }}
                          className={`relative transition-transform duration-150 rounded-[10px] ${
                            isCheat || isProof ? 'qayd-lit' : isMarked(trick.plays.map((p) => p.card)) ? inShade([play.card]) : ''
                          }`}
                        >
                          {openingStep >= 1 ? (
                            <PlayingCard
                              card={play.card}
                              selectable={canClick}
                              dimmed={isAccuser ? !canClick : undefined}
                              onClick={
                                canClick
                                  ? () => handleCardInTrickClick(trick.index, play)
                                  : undefined
                              }
                              style={cardSize}
                              className="hover:!translate-y-0"
                            />
                          ) : (
                            <CardPlace size={cardSize} />
                          )}
                          {isCheat && <PickedMark />}
                          {isProof && <PickedMark proof />}
                        </div>
                        <span
                          dir={dir()}
                          className={`px-2.5 rounded-full font-bold truncate ${isPhone ? 'max-w-[176px] text-[max(29px,var(--least))]' : 'max-w-[134px] px-1.5! text-[24px]'} ${
                            isOpponentPlay ? `text-[var(--night-700)] ${isAccuser && !canClick ? 'bg-[#a89878]' : 'bg-[#f8ebcf]'}` : 'bg-[var(--night-600)]'
                          }`}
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

          {/* 4-Player revealed remaining HANDS grid (2x2) */}
          <div className="shrink-0">
            <div
              data-testid="qayd-revealed-hands"
              className={`grid ${isPhone ? 'grid-cols-2' : 'grid-cols-4'} gap-4`}
            >
              {handGridSeats.map(({ seat, rel }) => {
                const p = match.players[seat];
                const cards = round.revealedHands[seat] ?? [];
                const isOffenderHand = isAccuser && pickingProof && seat === cheatCard.seat;

                return (
                  <div
                    key={seat}
                    data-testid={`qayd-hand-seat-${seat}`}
                    data-off={(isAccuser && !isOffenderHand) || undefined}
                    className="qayd-well rounded-2xl border-4 border-[var(--line)] bg-[var(--night-800)] overflow-hidden"
                  >
                    <div className={`px-4 py-1 flex items-center justify-between ${isOffenderHand ? 'team-us qayd-row-now' : 'qayd-row-name bg-[var(--night-500)]'}`}>
                      <span className="text-[max(28px,var(--least,0px))] font-bold truncate">
                        {nameOf(p)}
                      </span>
                      <SeatCompassDots relPos={rel} />
                    </div>

                    <div
                      dir="ltr"
                      className={`p-3 grid grid-cols-3 gap-2 place-items-center min-h-[120px] ${inShade(cards)}`}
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
                              data-card={card.id}
                              className={`relative transition-transform duration-150 rounded-[9px] ${
                                isProof ? 'qayd-lit' : isMarked(cards) ? inShade([card]) : ''
                              }`}
                            >
                              {openingStep >= 2 ? (
                                <PlayingCard
                                  card={card}
                                  selectable={isOffenderHand}
                                  dimmed={isAccuser ? !isOffenderHand : undefined}
                                  onClick={
                                    isOffenderHand
                                      ? () => handleCardInRevealedHandClick(seat, card)
                                      : undefined
                                  }
                                  style={handCardSize}
                                  className="hover:!translate-y-0"
                                />
                              ) : (
                                <CardPlace size={handCardSize} />
                              )}
                              {isProof && <PickedMark proof />}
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

        {/* What was wrong with the card: near the thumb, and only while it is being asked */}
        {isAccuser && isHokm && step === 'type' && (
          <div
            data-testid="qayd-type-tabs"
            className={`qayd-foot animate-sawa-slide shrink-0 border-t-4 border-[var(--line)] bg-[var(--night-600)] px-5 pt-5 pb-7 grid gap-x-4 gap-y-5 ${isPhone ? 'grid-cols-2' : 'grid-cols-4'}`}
          >
            {HOKM_QAYD_TYPES.map((item) => (
              <button
                key={item.type}
                type="button"
                data-testid={`qayd-type-${item.type}`}
                onClick={() => setViolationType(item.type)}
                className="btn-sand min-h-[136px] rounded-2xl px-3 py-2 font-bold cursor-pointer"
              >
                <span className="block text-[34px] leading-tight">{t(item.label)}</span>
                <span className={`mt-1 block leading-tight text-balance ${isPhone ? 'text-[29px]' : 'text-[26px]'}`}>{t(item.meaning)}</span>
              </button>
            ))}
          </div>
        )}

        <div className="qayd-foot shrink-0 px-6 pt-4 pb-6 land:pt-2 land:pb-4 bg-[var(--night-800)] border-t-4 border-[var(--line)] flex items-center justify-between gap-4">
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
              className="btn-gold px-14 h-[114px] land:h-[96px] rounded-2xl text-[38px] font-bold cursor-pointer"
            >
              {t('إغلاق')}
            </button>
          ) : isAccuser ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                data-testid="qayd-no-cheat-btn"
                onClick={onCancelQayd}
                className="btn-sand px-6 h-[114px] land:h-[96px] rounded-2xl text-[32px] leading-tight font-bold whitespace-nowrap cursor-pointer"
                title={t('إنهاء القيد بدون مخالفة')}
              >
                {t('لا يوجد غش')}
                <span className={`block text-[#8f1d15] ${isPhone ? 'text-[29px]' : 'text-[25px]'}`}>{t('تنحسب عليك')}</span>
              </button>
              <button
                type="button"
                data-testid="qayd-confirm-btn"
                disabled={!canSubmit}
                onClick={handleSubmit}
                className={[
                  'px-12 h-[114px] land:h-[96px] rounded-2xl text-[38px] font-bold',
                  canSubmit
                    ? 'btn-gold qayd-ready cursor-pointer'
                    : 'btn-night',
                ].join(' ')}
              >
                {t('قيد')}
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

export const QaydInspectModal: React.FC<QaydInspectModalProps> = (props) => {
  const { phase, round } = props.match;
  const open =
    (phase === 'qayd_review' && Boolean(round?.qaydSession)) || (phase === 'qayd_verdict' && Boolean(round?.qaydResult));
  return <Leaving>{open && <QaydWindow {...props} />}</Leaving>;
};

export const QaydModal = QaydCatchTray;
