import React, { useEffect, useState } from 'react';
import {
  ClientMatchView,
  Contest,
  RankedResult,
  SUIT_NAMES_AR,
  SUIT_SYMBOLS,
  partnerOf,
  teamOf,
} from '@kammelhom/engine';
import { Bot } from 'lucide-react';
import { DiamondRain } from '../../animations/Burst';
import { CountUp } from '../../animations/CountUp';
import { useCalm } from '../../animations/useMotion';
import { CardBack } from '../cards/PlayingCard';
import { dir, nameOf, t } from '../../i18n';
import { RankedOutcome } from '../ranked/RankedOutcome';
import { useDialog } from './useDialog';

interface RoundSummaryModalProps {
  match: ClientMatchView;
  contest?: Contest;
  rankedResult: RankedResult | null;
  onNextRound: () => void;
  onRematch: () => void;
  onLeave: () => void;
}

const projectList = (items: { labelAr: string; abnat: number }[]) =>
  items.length === 0 ? (
    '—'
  ) : (
    <div className="mx-auto grid w-max grid-cols-[auto_auto] gap-x-7 text-[30px] leading-[44px]">
      {items.map((p, i) => (
        <React.Fragment key={i}>
          <span className="text-start">{t(p.labelAr)}</span>
          <span>{p.abnat}</span>
        </React.Fragment>
      ))}
    </div>
  );

/** The scores window after a round (shown 0.3s after the last trick is swept), and the match result. */
export const RoundSummaryModal: React.FC<RoundSummaryModalProps> = ({
  match,
  contest,
  rankedResult,
  onNextRound,
  onRematch,
  onLeave,
}) => {
  const [delayedVisible, setDelayedVisible] = useState(false);
  /** A tap anywhere ends the counting and the movement. */
  const [skipped, setSkipped] = useState(false);
  const calm = useCalm();

  const isMatchOver = match.phase === 'match_over';
  const summary = match.round?.summary;

  useEffect(() => {
    setDelayedVisible(false);
    setSkipped(false);
    // After كبوت the table was covered already
    const id = window.setTimeout(() => setDelayedVisible(true), summary?.outcome === 'kaboot' ? 0 : 300);
    return () => window.clearTimeout(id);
  }, [match.phase, summary?.roundNumber]);

  const myTeam = teamOf(match.viewerSeat);

  const weWon = match.winnerTeam === myTeam;
  const open = delayedVisible && Boolean(summary || isMatchOver);
  const dialog = useDialog(open);

  if (!open) return null;

  if (isMatchOver) {
    const myTotal = myTeam === 'us' ? match.scoreUs : match.scoreThem;
    const oppTotal = myTeam === 'us' ? match.scoreThem : match.scoreUs;
    const last = summary && { us: summary.pointsUs, them: summary.pointsThem };
    const myBefore = Math.max(0, myTotal - (last?.[myTeam] ?? 0));
    const oppBefore = Math.max(0, oppTotal - (last?.[myTeam === 'us' ? 'them' : 'us'] ?? 0));
    const isRanked = contest?.kind === 'ranked';

    return (
      <div
        data-skip={skipped || undefined}
        onPointerDown={() => setSkipped(true)}
        className={`animate-fade-in absolute inset-y-0 -inset-x-[2000px] z-50 flex items-center justify-center p-10 ${weWon ? 'bg-black/60' : 'bg-black/75'}`}
      >
        {weWon && (
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[1400px] -translate-x-1/2 overflow-hidden">
            {!calm && !skipped && <DiamondRain height={2300} />}
          </div>
        )}
        <div
          {...dialog}
          aria-labelledby="match-over-title"
          dir={dir()}
          className={`paper match-end ${weWon ? 'match-won' : 'match-lost'} relative px-10 ${isRanked ? 'py-7' : 'py-10'} w-[860px] text-center`}
        >
          {!isRanked &&
            (weWon ? (
              <div className="prize" aria-hidden="true">
                <img src="assets/look/prize.webp" alt="" draggable={false} className="match-prize" />
              </div>
            ) : (
              <div className="relative mx-auto mb-6 h-36 w-40" aria-hidden="true">
                <CardBack className="absolute left-3 top-2 -rotate-12" style={{ width: 84, height: 124 }} />
                <CardBack className="absolute right-3 top-2 rotate-12" style={{ width: 84, height: 124 }} />
              </div>
            ))}
          <h2 id="match-over-title" className="text-[48px] font-bold">
            {match.winnerTeam === null
              ? t('الصكة ملغاة')
              : weWon
                ? t('مبروك! فزنا بالصكة')
                : t('انتهت الصكة — فاز الخصم')}
          </h2>
          {weWon && !isRanked && (
            <div className="winners">
              {([match.viewerSeat, partnerOf(match.viewerSeat)] as const).map((seat) => {
                const p = match.players[seat];
                return (
                  <div key={seat}>
                    <span className="winner-face">
                      {p.avatarUrl ? <img src={p.avatarUrl} alt="" /> : <b>{nameOf(p).slice(0, 1)}</b>}
                    </span>
                    <span className="face-ring" aria-hidden="true" />
                    <bdi className="winner-name">
                      {p.isBot && <Bot size={28} strokeWidth={2.6} aria-label={t('كمبيوتر')} />}
                      {nameOf(p)}
                    </bdi>
                  </div>
                );
              })}
            </div>
          )}
          <div className={`grid grid-cols-2 gap-6 ${isRanked ? 'my-5' : 'my-8'}`}>
            {[
              [t('لنا'), myTotal, weWon, myBefore],
              [t('لهم'), oppTotal, match.winnerTeam !== null && !weWon, oppBefore],
            ].map(([label, total, won, before], i) => (
              <div
                key={String(label)}
                className={`rounded-3xl border-4 border-[var(--line)] ${isRanked ? 'py-2' : 'p-6'} font-bold ${won ? 'team-us' : 'bg-[#ead7b0]'}`}
              >
                <div className="text-[32px]">{label}</div>
                <div className="text-[72px] leading-none mt-2">
                  <CountUp from={Number(before)} to={Number(total)} delayMs={350} done={skipped} silent={i > 0} />
                </div>
              </div>
            ))}
          </div>
          {isRanked ? (
            <div className="mb-5 min-h-40 flex items-center justify-center" role="status">
              {rankedResult ? (
                <RankedOutcome result={rankedResult} large skipped={skipped} />
              ) : (
                <span className="text-[32px] font-bold">{t('نحسب نقاطك...')}</span>
              )}
            </div>
          ) : (
            <button
              type="button"
              data-testid="match-over-rematch"
              onClick={onRematch}
              className="btn-go w-full py-5 rounded-3xl font-bold text-[36px] cursor-pointer"
            >
              {t('صكة جديدة')}
            </button>
          )}
          <button
            type="button"
            data-testid="match-over-leave"
            onClick={onLeave}
            className="btn-sand w-full mt-5 py-3 rounded-3xl font-bold text-[32px] cursor-pointer"
          >
            {t('خروج')}
          </button>
        </div>
      </div>
    );
  }

  if (!summary) return null;

  const usIsOurTeam = myTeam === 'us';
  const trickUs = usIsOurTeam ? summary.trickAbnatUs : summary.trickAbnatThem;
  const trickThem = usIsOurTeam ? summary.trickAbnatThem : summary.trickAbnatUs;
  const ardForUs = summary.ardTeam === myTeam;
  const ardForThem = summary.ardTeam !== null && summary.ardTeam !== myTeam;

  // Up to 5 project entries per team (Project 1..5)
  const projectsForUs = summary.projectItems.filter((p) => p.team === myTeam).slice(0, 5);
  const projectsForThem = summary.projectItems.filter((p) => p.team !== myTeam).slice(0, 5);

  const displayProjectAbnat = (p: { type: string; abnat: number }) =>
    summary.mode === 'sun' && p.type === '400' ? 200 : p.abnat;

  const abnatTotalUs =
    (usIsOurTeam ? summary.abnatUs : summary.abnatThem) +
    projectsForUs.reduce((s, p) => s + displayProjectAbnat(p), 0);
  const abnatTotalThem =
    (usIsOurTeam ? summary.abnatThem : summary.abnatUs) +
    projectsForThem.reduce((s, p) => s + displayProjectAbnat(p), 0);

  const ptsUs = usIsOurTeam ? summary.pointsUs : summary.pointsThem;
  const ptsThem = usIsOurTeam ? summary.pointsThem : summary.pointsUs;

  const buyerLabel = summary.buyerTeam === myTeam ? t('فريقنا') : t('فريق الخصم');
  const isRedTrump = summary.trumpSuit === 'hearts' || summary.trumpSuit === 'diamonds';

  const totalUs = usIsOurTeam ? summary.totalUsAfter : summary.totalThemAfter;
  const totalThem = usIsOurTeam ? summary.totalThemAfter : summary.totalUsAfter;
  const weTookRound = ptsUs > ptsThem;

  // A doubled round or a gahwa goes to one team whole, and that need not be the buyer's
  const buyerLost =
    summary.outcome === 'khosara' ||
    ((summary.outcome === 'gahwa' || (summary.outcome === 'normal' && summary.doubleLevel !== 1)) && !summary.buyerSucceeded);
  const purchaseGood =
    !buyerLost &&
    summary.outcome !== 'qayd_valid' &&
    summary.outcome !== 'qayd_false';

  const rows: { label: string; us: React.ReactNode; them: React.ReactNode }[] = [
    { label: t('الأكلات'), us: trickUs, them: trickThem },
    { label: t('الأرض'), us: ardForUs ? 10 : '—', them: ardForThem ? 10 : '—' },
    { label: t('المشاريع'), us: projectList(projectsForUs), them: projectList(projectsForThem) },
    { label: t('الأبناط'), us: abnatTotalUs, them: abnatTotalThem },
  ];

  return (
    <div
      data-testid="round-summary-modal"
      data-skip={skipped || undefined}
      onPointerDown={() => setSkipped(true)}
      className="animate-fade-in absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/65 flex items-center justify-center p-8 land:p-3"
    >
      <div
        {...dialog}
        aria-label={t('النشرة')}
        dir={dir()}
        className="animate-pop-in relative w-[920px] flex flex-col gap-6 land:max-h-full land:gap-3 outline-none"
      >
        <div className="paper overflow-hidden font-bold land:min-h-0 land:overflow-y-auto">
          <div className="px-6 pt-5 pb-4 land:py-2 text-center">
            <div className="flex justify-around gap-4 text-[30px]">
              <div>
                {t('اللعبة:')}{' '}
                {summary.mode === 'sun' ? t('صن') : t('حكم')}{' '}
                {summary.mode !== 'sun' && summary.trumpSuit && (
                  <>
                    {t(SUIT_NAMES_AR[summary.trumpSuit])}{' '}
                    <span className={isRedTrump ? 'text-red-600' : ''}>{SUIT_SYMBOLS[summary.trumpSuit]}</span>
                  </>
                )}
              </div>
              <div>
                {t('المشتري أو المدبل:')} {buyerLabel}
              </div>
            </div>
            <div className="mt-2 land:mt-0 text-[36px]">
              {t('نتيجة الشراء:')}{' '}
              <span className="verdict" data-good={summary.outcome === 'kaboot' ? weTookRound : purchaseGood} data-big={summary.outcome === 'kaboot' || undefined}>
                {buyerLost
                  ? t('خسرانة')
                  : summary.outcome === 'kaboot'
                    ? t('كبّوت!')
                    : summary.outcome === 'qayd_valid' || summary.outcome === 'qayd_false'
                      ? t(summary.outcomeLabelAr)
                      : t('ربحانة')}
              </span>
            </div>
            {summary.qaydResult && (
              <div className="mt-3 land:mt-1 rounded-2xl bg-[#ead7b0] px-6 py-3 land:py-1 text-[28px]">
                {t(summary.qaydResult.summaryAr)}
              </div>
            )}
          </div>

          <div className="grid grid-cols-[260px_1fr_1fr] items-center bg-[var(--night-600)] py-3 land:py-1 text-center text-[34px] text-[var(--night-ink)]">
            <div>{t('النشرة')}</div>
            <div>{t('لنا')}</div>
            <div>{t('لهم')}</div>
          </div>
          <div className="divide-y-2 divide-[#d9c193]">
            {rows.map((row, i) => (
              <div key={row.label} style={{ animationDelay: `${60 + i * 50}ms` }} className="score-row grid grid-cols-[260px_1fr_1fr] items-center py-4 land:py-1.5 text-center text-[36px]">
                <div className="text-[31px] text-[#6b5130]">{row.label}</div>
                <div>{row.us}</div>
                <div>{row.them}</div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-[260px_1fr_1fr] items-stretch border-t-5 border-[var(--line)] text-center text-[54px] leading-[84px] land:text-[44px] land:leading-[58px]">
            <div className="text-[34px]">{t('النتيجة')}</div>
            <div className={weTookRound ? 'score-won' : ''}>{ptsUs}</div>
            <div className={ptsThem > ptsUs ? 'score-won' : ''}>{ptsThem}</div>
          </div>
          <div className="grid grid-cols-[260px_1fr_1fr] items-center border-t-5 border-[var(--line)] bg-[var(--night-700)] text-center text-[60px] leading-[92px] text-[#f8ebcf] land:text-[46px] land:leading-[62px]">
            <div className="text-[31px] leading-tight">
              {t('المجموع')}
              <div className="text-[24px] opacity-75 land:hidden">{t('الصكة إلى {0}', match.settings.targetScore)}</div>
            </div>
            <div>
              <CountUp from={totalUs - ptsUs} to={totalUs} delayMs={380} done={skipped} silent={!weTookRound} />
            </div>
            <div>
              <CountUp from={totalThem - ptsThem} to={totalThem} delayMs={380} done={skipped} silent={weTookRound} />
            </div>
          </div>
        </div>

        {/* No Qayd button once النشرة is shown */}
        <button
          type="button"
          data-testid="round-summary-next-btn"
          onClick={onNextRound}
          className="btn-go w-full py-9 land:py-5 land:mb-2 rounded-2xl font-bold text-[40px] cursor-pointer"
        >
          {summary.totalUsAfter >= match.settings.targetScore ||
          summary.totalThemAfter >= match.settings.targetScore
            ? t('عرض نتيجة الصكة')
            : t('عودة / الجولة التالية')}
        </button>
      </div>
    </div>
  );
};
