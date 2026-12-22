import React from 'react';
import { ClientMatchView, SUIT_SYMBOLS, teamOf } from '@kammelhom/engine';
import { Trophy, X } from 'lucide-react';
import { dir, t } from '../../i18n';

interface ScoreboardModalProps {
  match: ClientMatchView;
  onClose: () => void;
}

export const ScoreboardModal: React.FC<ScoreboardModalProps> = ({
  match,
  onClose,
}) => {
  const myTeam = teamOf(match.viewerSeat);
  const myScore = myTeam === 'us' ? match.scoreUs : match.scoreThem;
  const oppScore = myTeam === 'us' ? match.scoreThem : match.scoreUs;

  return (
    <div className="absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/70 flex items-center justify-center p-10">
      <div
        dir={dir()}
        className="animate-pop-in bg-[#faf6eb] text-slate-900 border-4 border-amber-500/90 rounded-[36px] p-9 w-[860px] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b-2 border-amber-900/15 pb-5 mb-5">
          <div className="flex items-center gap-3">
            <Trophy className="w-10 h-10 text-amber-600" />
            <h2 className="text-[36px] font-black text-[var(--night-800)]">
              {t('النشرة (الصكة إلى')} {match.settings.targetScore})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('إغلاق')}
            className="w-14 h-14 rounded-2xl bg-amber-900/10 hover:bg-amber-900/20 text-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-8 h-8" />
          </button>
        </div>

        <div className="grid grid-cols-3 text-center font-black text-[32px] pb-4 border-b-2 border-[var(--night-800)]/20">
          <div className="text-[#8a5a08]">{t('لنا (')}{myScore})</div>
          <div className="text-slate-500 text-[24px] self-center">{t('الجولة')}</div>
          <div className="text-rose-800">{t('لهم (')}{oppScore})</div>
        </div>

        <div className="max-h-[740px] overflow-y-auto divide-y divide-amber-900/15">
          {match.history.length === 0 ? (
            <div className="py-16 text-center text-[28px] text-slate-500 font-bold">
              {t('لم تنتهِ أي جولة بعد')}
            </div>
          ) : (
            match.history.map((h) => {
              const pUs = myTeam === 'us' ? h.pointsUs : h.pointsThem;
              const pThem = myTeam === 'us' ? h.pointsThem : h.pointsUs;
              const tUs = myTeam === 'us' ? h.totalUsAfter : h.totalThemAfter;
              const tThem = myTeam === 'us' ? h.totalThemAfter : h.totalUsAfter;
              return (
                <div
                  key={h.roundNumber}
                  className="grid grid-cols-3 text-center py-4 text-[28px] items-center"
                >
                  <div className="font-black text-[var(--night-500)]">
                    +{pUs}
                    <span className="block text-[20px] text-slate-500 font-bold">({tUs})</span>
                  </div>
                  <div className="text-[22px] font-bold text-slate-700">
                    <div>
                      #{h.roundNumber}{' '}
                      {h.mode === 'sun'
                        ? t('صن')
                        : `${t('حكم')} ${h.trumpSuit ? SUIT_SYMBOLS[h.trumpSuit] : ''}`}
                    </div>
                    <div className="text-[19px] text-amber-700">{t(h.outcomeLabelAr)}</div>
                  </div>
                  <div className="font-black text-rose-900">
                    +{pThem}
                    <span className="block text-[20px] text-slate-500 font-bold">({tThem})</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
