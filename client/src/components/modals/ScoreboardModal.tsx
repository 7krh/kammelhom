import React from 'react';
import { ClientMatchView, SUIT_SYMBOLS, teamOf } from '@kammelhom/engine';
import { X } from '../Icons';
import { dir, t } from '../../i18n';
import { useDialog } from './useDialog';

interface ScoreboardModalProps {
  match: ClientMatchView;
  onClose: () => void;
}

export const ScoreboardModal: React.FC<ScoreboardModalProps> = ({
  match,
  onClose,
}) => {
  const dialog = useDialog(true, onClose);
  const myTeam = teamOf(match.viewerSeat);
  const myScore = myTeam === 'us' ? match.scoreUs : match.scoreThem;
  const oppScore = myTeam === 'us' ? match.scoreThem : match.scoreUs;

  return (
    <div
      onClick={onClose}
      className="animate-fade-in absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/65 flex items-center justify-center p-10"
    >
      <div
        {...dialog}
        aria-labelledby="scoreboard-title"
        dir={dir()}
        onClick={(e) => e.stopPropagation()}
        className="paper animate-pop-in w-[880px] overflow-hidden"
      >
        <div className="flex items-center justify-between py-5 ps-9 pe-5">
          <h2 id="scoreboard-title" className="text-[38px] font-bold">
            {t('النشرة (الصكة إلى')} {match.settings.targetScore})
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('إغلاق')}
            className="btn-sand relative after:absolute after:-inset-5 w-[84px] h-[76px] mb-1 rounded-2xl flex items-center justify-center cursor-pointer"
          >
            <X className="w-10 h-10" />
          </button>
        </div>

        <div className="sheet-head grid grid-cols-3 items-center text-center font-bold py-3 bg-[var(--night-600)] text-[var(--night-ink)]">
          <div className="text-[36px]">{t('لنا (')}{myScore})</div>
          <div className="text-[30px]">{t('الجولة')}</div>
          <div className="text-[36px]">{t('لهم (')}{oppScore})</div>
        </div>

        <div className="max-h-[740px] land:max-h-[540px] overflow-y-auto">
          {match.history.length === 0 ? (
            <div className="py-16 text-center text-[32px] font-bold">
              {t('لم تنتهِ أي جولة بعد')}
            </div>
          ) : (
            match.history.map((h) => {
              const pUs = myTeam === 'us' ? h.pointsUs : h.pointsThem;
              const pThem = myTeam === 'us' ? h.pointsThem : h.pointsUs;
              const tUs = myTeam === 'us' ? h.totalUsAfter : h.totalThemAfter;
              const tThem = myTeam === 'us' ? h.totalThemAfter : h.totalUsAfter;
              const isRed = h.trumpSuit === 'hearts' || h.trumpSuit === 'diamonds';
              return (
                <div
                  key={h.roundNumber}
                  data-won={pUs === pThem ? undefined : pUs > pThem ? 'us' : 'them'}
                  className="sheet-round grid grid-cols-3 text-center py-3 items-center font-bold"
                >
                  <div className="text-[36px] leading-tight">
                    <bdi dir="ltr">+{pUs}</bdi>
                    <span className="block text-[26px] text-[#654e33]">{tUs}</span>
                  </div>
                  <div className="text-[30px] leading-snug">
                    <div>
                      <bdi dir="ltr">#{h.roundNumber}</bdi>{' '}
                      {h.mode === 'sun' ? t('صن') : t('حكم')}{' '}
                      {h.mode !== 'sun' && h.trumpSuit && (
                        <span className={isRed ? 'text-red-600' : ''}>{SUIT_SYMBOLS[h.trumpSuit]}</span>
                      )}
                    </div>
                    <div className="text-[26px] text-[#654e33]">{t(h.outcomeLabelAr)}</div>
                  </div>
                  <div className="text-[36px] leading-tight">
                    <bdi dir="ltr">+{pThem}</bdi>
                    <span className="block text-[26px] text-[#654e33]">{tThem}</span>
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
