import React, { useEffect } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { RankedResult } from '@kammelhom/engine';
import { soundEngine } from '../../audio/sounds';
import { RANK_NAMES, count } from '../../online/text';
import { t } from '../../i18n';
import { RankBadge } from './RankBadge';

/** The win and loss sounds end before this. */
const RESULT_SOUND_MS = 3000;

/** What a ranked match did to my points. Drawn on a dark panel, or larger on the table's paper. */
export const RankedOutcome: React.FC<{ result: RankedResult; large?: boolean }> = ({ result, large = false }) => {
  const { outcome, pointsBefore, pointsAfter, rankBefore, rankAfter, placementsLeft } = result;
  const change = pointsAfter - pointsBefore;
  const moved = rankAfter !== null && rankAfter !== rankBefore;
  const up = moved && (rankBefore === null || change > 0);

  useEffect(() => {
    if (!moved) return;
    const id = window.setTimeout(() => soundEngine.playRankChange(up), RESULT_SOUND_MS);
    return () => window.clearTimeout(id);
  }, [moved, up]);

  const note = large ? 'text-[28px]' : 'text-sm';
  return (
    <div data-testid="ranked-outcome" className={`flex items-center justify-center font-bold ${large ? 'gap-8' : 'gap-5'}`}>
      <RankBadge rank={rankAfter} className={large ? 'w-40 h-40' : 'w-24 h-24'} />
      <div className="text-start leading-snug">
        {moved && rankAfter && (
          <div className={`flex items-center gap-2 ${large ? 'text-[40px]' : 'text-xl'}`} data-testid="ranked-moved">
            {t(RANK_NAMES[rankAfter])}
            {rankBefore && (up ? <ArrowUp className="w-[1em] h-[1em]" /> : <ArrowDown className="w-[1em] h-[1em]" />)}
          </div>
        )}
        {placementsLeft > 0 ? (
          <div className={large ? 'text-[34px]' : 'text-lg'}>{t('باقي {0} وتطلع رتبتك', count(placementsLeft, 'match'))}</div>
        ) : (
          <>
            <div className={`flex items-baseline gap-3 ${large ? 'text-[56px]' : 'text-3xl'}`}>
              <span>{pointsAfter}</span>
              {change !== 0 && (
                <bdi dir="ltr" className={large ? 'text-[38px] text-[#8a5a08]' : 'text-xl text-[#f0c662]'}>
                  {change > 0 ? `+${change}` : `−${-change}`}
                </bdi>
              )}
            </div>
            {change !== 0 && <div className={`${note} opacity-80`}>{t('كانت {0}', pointsBefore)}</div>}
          </>
        )}
        {outcome === 'void' && <div className={note}>{t('الصكة ملغاة، ونقاطك ما تغيّرت')}</div>}
        {outcome === 'left' && <div className={note}>{t('انحسبت عليك خسارة لأنك طلعت')}</div>}
        {outcome === 'loss' && change === 0 && placementsLeft === 0 && (
          <div className={note}>{t('خويك طلع، فما نقصت نقاطك')}</div>
        )}
      </div>
    </div>
  );
};
