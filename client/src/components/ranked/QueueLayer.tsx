import React from 'react';
import type { QueueStatus, RankedResult } from '@kammelhom/engine';
import { clock, count, useNow } from '../../online/text';
import { t } from '../../i18n';
import { LobbyDialog, useArt } from '../lobby/LobbyParts';
import { RankedOutcome } from './RankedOutcome';

/** Under the menu's header while searching. */
export const QueueBar: React.FC<{ status: QueueStatus; connected: boolean; onLeave: () => void }> = ({
  status,
  connected,
  onLeave,
}) => {
  const now = useNow();
  const art = useArt();
  return (
    <div data-testid="queue-bar" className="quick-bar shrink-0 lobby-in">
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 py-2 flex items-center gap-3">
        <div className="quick-rug" aria-hidden="true">
          <img src={`${art}/jalsa-pack.webp`} alt="" draggable={false} className="quick-pack" />
        </div>
        <div className="flex-1 min-w-0 leading-tight sm:flex sm:items-center sm:gap-4" role="status">
          <div className="text-sm sm:text-base font-bold">{connected ? t('نبحث لك عن صكة') : t('جاري الاتصال...')}</div>
          <div className="text-xs sm:text-sm font-semibold">
            {t('{0} في البحث', count(status.searching, 'player'))}
          </div>
        </div>
        <span dir="ltr" className="text-xl font-bold tabular-nums text-[#6b140f]">
          {clock(now - status.waitingSince)}
        </span>
        <button
          type="button"
          data-testid="queue-leave"
          onClick={onLeave}
          className="btn-sand h-11 px-4 mb-0.5 rounded-xl text-sm font-bold cursor-pointer"
        >
          {t('إلغاء')}
        </button>
      </div>
    </div>
  );
};

/** For a result that arrives when the table is already gone. */
export const ResultDialog: React.FC<{ result: RankedResult; onClose: () => void }> = ({ result, onClose }) => (
  <LobbyDialog title={t('نتيجة الصكة التنافسية')} testId="ranked-result-dialog" maxWidth="max-w-sm" onClose={onClose}>
    <div className="py-3">
      <RankedOutcome result={result} />
    </div>
  </LobbyDialog>
);
