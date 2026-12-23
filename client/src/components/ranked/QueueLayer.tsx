import React from 'react';
import type { QueueStatus, RankedResult } from '@kammelhom/engine';
import { clock, count, useNow } from '../../online/text';
import { t } from '../../i18n';
import { LobbyDialog } from '../lobby/LobbyParts';
import { Spinner } from '../lobby/OnlineParts';
import { RankedOutcome } from './RankedOutcome';

/** Under the menu's header while searching. */
export const QueueBar: React.FC<{ status: QueueStatus; connected: boolean; onLeave: () => void }> = ({
  status,
  connected,
  onLeave,
}) => {
  const now = useNow();
  return (
    <div data-testid="queue-bar" className="shrink-0 lobby-in bg-[var(--night-900)] border-b-2 border-[var(--line)] text-[#f8ebcf]">
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 py-2 flex items-center gap-3">
        <span className="text-[#e3ac36]">
          <Spinner />
        </span>
        <div className="flex-1 min-w-0 leading-tight sm:flex sm:items-center sm:gap-4" role="status">
          <div className="text-sm sm:text-base font-bold">{connected ? t('نبحث لك عن صكة') : t('جاري الاتصال...')}</div>
          <div className="text-xs sm:text-sm font-semibold text-[#d9c7a4]">
            {t('{0} في البحث', count(status.searching, 'player'))}
          </div>
        </div>
        <span dir="ltr" className="text-xl font-bold tabular-nums text-[#f0c662]">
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
