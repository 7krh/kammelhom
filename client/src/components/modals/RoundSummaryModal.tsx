import React, { useEffect, useState } from 'react';
import {
  ClientMatchView,
  SUIT_NAMES_AR,
  SUIT_SYMBOLS,
  teamOf,
} from '@kammelhom/engine';
import { Trophy } from 'lucide-react';
import { useMotion } from '../../animations/useMotion';
import { dir, t } from '../../i18n';

interface RoundSummaryModalProps {
  match: ClientMatchView;
  onNextRound: () => void;
  onRematch: () => void;
  onLeave: () => void;
}

/**
 * `RoundBoardPopup - Baloot`:
 * - Waits 0.3s after trick sweep before appearing
 * - Displays Game Mode, Bidder/Doubler, Result status, 5 Project slots,
 *   Eatings (الأكلات), Floor (الأرض), Points (الأبناط), Result (النتيجة)
 * - Runs Winner Score Animation (1.65s) or Loser Score (3.0s)
 */
export const RoundSummaryModal: React.FC<RoundSummaryModalProps> = ({
  match,
  onNextRound,
  onRematch,
  onLeave,
}) => {
  const [delayedVisible, setDelayedVisible] = useState(false);

  const isMatchOver = match.phase === 'match_over';
  const summary = match.round?.summary;

  useEffect(() => {
    setDelayedVisible(false);
    const id = window.setTimeout(() => setDelayedVisible(true), 300);
    return () => window.clearTimeout(id);
  }, [match.phase, summary?.roundNumber]);

  const myTeam = teamOf(match.viewerSeat);

  const weWonRoundOrMatch = isMatchOver
    ? match.winnerTeam === myTeam
    : summary
      ? myTeam === 'us'
        ? summary.pointsUs > summary.pointsThem
        : summary.pointsThem > summary.pointsUs
      : false;

  const scoreAnimRef = useMotion('resultIn', delayedVisible && Boolean(summary || isMatchOver));

  if ((!summary && !isMatchOver) || !delayedVisible) return null;

  if (isMatchOver) {
    const weWon = match.winnerTeam === myTeam;
    const myTotal = myTeam === 'us' ? match.scoreUs : match.scoreThem;
    const oppTotal = myTeam === 'us' ? match.scoreThem : match.scoreUs;

    return (
      <div className="absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/70 flex items-center justify-center p-10">
        <div
          dir={dir()}
          className="animate-pop-in relative bg-[#f7ead1] border-4 border-amber-500 rounded-[40px] p-10 w-[860px] text-center shadow-2xl"
        >
          {weWon && (
            <div ref={scoreAnimRef} className="pointer-events-none absolute -inset-16 -z-10 flex items-center justify-center">
              <img
                src="/assets/fx/win-burst.webp"
                alt=""
                draggable={false}
                className="w-[520px] h-[520px] object-contain opacity-65 animate-spin-slow mix-blend-screen"
              />
            </div>
          )}
          <Trophy className="w-28 h-28 text-amber-600 mx-auto mb-4" />
          <h2 className="text-[48px] font-black text-slate-900">
            {weWon ? t('مبروك! فزنا بالصكة 🎉') : t('انتهت الصكة — فاز الخصم')}
          </h2>
          <div className="grid grid-cols-2 gap-6 my-8">
            <div className="rounded-3xl bg-white border-2 border-stone-300 p-7 shadow">
              <div className="text-[26px] font-extrabold text-[#8a5a08]">{t('لنا')}</div>
              <div className="text-[64px] font-black text-slate-900 leading-none mt-2">
                {myTotal}
              </div>
            </div>
            <div className="rounded-3xl bg-white border-2 border-stone-300 p-7 shadow">
              <div className="text-[26px] font-extrabold text-rose-700">{t('لهم')}</div>
              <div className="text-[64px] font-black text-slate-900 leading-none mt-2">
                {oppTotal}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onRematch}
            className="btn-go w-full py-5 rounded-3xl text-white font-black text-[34px] cursor-pointer"
          >
            {t('صكة جديدة')}
          </button>
          <button
            type="button"
            data-testid="match-over-leave"
            onClick={onLeave}
            className="btn-sand w-full mt-4 py-4 rounded-3xl font-black text-[30px] cursor-pointer"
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
  const projectRows = Math.max(2, projectsForUs.length, projectsForThem.length);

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
  const modeLabel =
    summary.mode === 'sun'
      ? t('صن')
      : `${t('حكم')} ${summary.trumpSuit ? `${t(SUIT_NAMES_AR[summary.trumpSuit])} ${SUIT_SYMBOLS[summary.trumpSuit]}` : ''}`;

  const purchaseGood =
    summary.outcome !== 'khosara' &&
    summary.outcome !== 'qayd_valid' &&
    summary.outcome !== 'qayd_false';

  return (
    <div
      data-testid="round-summary-modal"
      className="absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/65 flex items-center justify-center p-8"
    >
      <div
        dir={dir()}
        className="animate-pop-in relative w-[920px] flex flex-col gap-5"
      >
        {/* Winner / Loser Score Animation accent */}
        <div
          ref={scoreAnimRef}
          className="pointer-events-none absolute -top-12 inset-x-0 flex items-center justify-between px-10 z-20"
        >
          {weWonRoundOrMatch && (
            <>
              <img src="/assets/fx/star-glow.webp" alt="" className="w-20 h-20 object-contain opacity-90" />
              <img src="/assets/fx/star-glow.webp" alt="" className="w-20 h-20 object-contain opacity-90" />
            </>
          )}
        </div>

        {/* Game and Catch Data Header (GameDataInfo) */}
        <div className="bg-[#f4f4f5] rounded-3xl border-2 border-stone-300 shadow-2xl overflow-hidden text-slate-800">
          <div className="grid grid-cols-2 text-center text-[28px] font-extrabold py-4 px-5 border-b border-stone-200 bg-white">
            <div>
              {t('اللعبة:')} <span className="font-black text-slate-950">{modeLabel}</span>
            </div>
            <div>
              {t('المشتري أو المدبل:')}{' '}
              <span className="font-black text-slate-950">{buyerLabel}</span>
            </div>
          </div>
          <div className="py-3.5 text-center text-[30px] font-black bg-[#eceef0]">
            {t('نتيجة الشراء:')}{' '}
            <span className={purchaseGood ? 'text-emerald-600' : 'text-rose-600'}>
              {summary.outcome === 'khosara'
                ? t('خسرانة')
                : summary.outcome === 'kaboot'
                  ? t('كبّوت!')
                  : summary.outcome === 'qayd_valid' || summary.outcome === 'qayd_false'
                    ? t(summary.outcomeLabelAr)
                    : t('ربحانة')}
            </span>
          </div>
        </div>

        {/* Qayd Verdict Banner */}
        {summary.qaydResult && (
          <div
            className={[
              'rounded-2xl px-6 py-3.5 text-[24px] font-black text-center border-2 shadow',
              summary.qaydResult.valid
                ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                : 'bg-rose-50 border-rose-500 text-rose-800',
            ].join(' ')}
          >
            {t(summary.qaydResult.summaryAr)}
          </div>
        )}

        {/* Two-Column Paper النشرة Details Sheet */}
        <div className="flex items-stretch shadow-2xl rounded-3xl overflow-hidden border-2 border-stone-400">
          {/* Titles Column (Main title Bar + Result title bar) */}
          <div className="w-[240px] bg-[#a7aaae] text-slate-900 font-black text-[28px] flex flex-col justify-between text-center shrink-0">
            <div className="bg-[#56585c] text-white py-4">{t('النشرة')}</div>
            <div className="py-4">{t('الأكلات')}</div>
            <div className="py-4">{t('الأرض')}</div>
            <div className="py-6 flex-1 flex items-center justify-center">{t('المشاريع')}</div>
            <div className="py-4 border-t-2 border-black/15">{t('الأبناط')}</div>
            <div className="py-5 bg-[#92b386] text-slate-950 font-black">{t('النتيجة')}</div>
          </div>

          {/* Team 1 (لنا) & Team 2 (لهم) Numbers Sheet */}
          <div className="flex-1 bg-[#f5f6f7] text-slate-900 flex flex-col justify-between">
            <div className="grid grid-cols-2 text-center font-black text-[30px] py-4 border-b-2 border-stone-300 bg-white">
              <div>{t('لنا')}</div>
              <div className="border-r-2 border-stone-300">{t('لهم')}</div>
            </div>

            <div className="grid grid-cols-2 text-center font-black text-[34px] py-4">
              <div>{trickUs}</div>
              <div className="border-r-2 border-stone-200">{trickThem}</div>
            </div>

            <div className="grid grid-cols-2 text-center font-black text-[34px] py-4">
              <div>{ardForUs ? '10' : '—'}</div>
              <div className="border-r-2 border-stone-200">{ardForThem ? '10' : '—'}</div>
            </div>

            {/* 5-Slot Projects Breakdown */}
            <div className="grid grid-cols-2 text-center text-[24px] font-extrabold py-4 flex-1 items-center">
              <div className="flex flex-col gap-2 px-6">
                {Array.from({ length: projectRows }).map((_, i) => {
                  const p = projectsForUs[i];
                  return (
                    <div key={i} className="flex items-center justify-between min-h-[34px]">
                      <span>{p ? t(p.labelAr) : i === 0 && projectsForUs.length === 0 ? '—' : ''}</span>
                      <span className="font-black">{p ? p.abnat : ''}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-col gap-2 px-6 border-r-2 border-stone-200">
                {Array.from({ length: projectRows }).map((_, i) => {
                  const p = projectsForThem[i];
                  return (
                    <div key={i} className="flex items-center justify-between min-h-[34px]">
                      <span>{p ? t(p.labelAr) : i === 0 && projectsForThem.length === 0 ? '—' : ''}</span>
                      <span className="font-black">{p ? p.abnat : ''}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 text-center font-black text-[34px] py-4 border-t-2 border-stone-300">
              <div>{abnatTotalUs}</div>
              <div className="border-r-2 border-stone-200">{abnatTotalThem}</div>
            </div>

            <div className="grid grid-cols-2 text-center font-black text-[44px] py-4 bg-[#c8cbcf]">
              <div>{ptsUs}</div>
              <div className="border-r-2 border-stone-400/60">{ptsThem}</div>
            </div>
          </div>
        </div>

        {/* Bottom Actions — no Qayd button once النشرة is shown */}
        <div className="flex items-center gap-4 mt-1">
          <button
            type="button"
            data-testid="round-summary-next-btn"
            onClick={onNextRound}
            className="btn-go flex-1 py-5 rounded-2xl text-white font-bold text-[32px] cursor-pointer"
          >
            {summary.totalUsAfter >= match.settings.targetScore ||
            summary.totalThemAfter >= match.settings.targetScore
              ? t('عرض نتيجة الصكة')
              : t('عودة / الجولة التالية')}
          </button>
        </div>
      </div>
    </div>
  );
};
