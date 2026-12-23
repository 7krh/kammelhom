import React from 'react';
import { QUICK_FILL_MS, QUICK_NOBODY_MS, type QuickStatus } from '@kammelhom/engine';
import { Bot, DoorOpen, Hourglass, Users } from 'lucide-react';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { clock, useNow } from '../../online/text';
import { t } from '../../i18n';
import { LobbyDialog, Places } from './LobbyParts';

/** What is true right now. Bots are never counted as people. */
const found = (searching: number, late: boolean) => {
  if (searching >= 3) return t('ثلاثة في البحث، باقي لاعب واحد');
  if (searching === 2) return t('اثنين في البحث، باقي لاعبين');
  return late ? t('ما فيه أحد غيرك الحين') : t('ندوّر لك لاعبين، وبعد {0} ثانية يكمّل الكمبيوتر', QUICK_FILL_MS / 1000);
};
const isLate = (status: QuickStatus, now: number) => now - status.waitingSince >= QUICK_NOBODY_MS;

/** Stands where the quick play button was, so the rest of the menu stays usable. */
export const QuickWaiting: React.FC<{ status: QuickStatus; connected: boolean; onLeave: () => void }> = ({
  status,
  connected,
  onLeave,
}) => {
  const now = useNow();
  return (
    <div
      data-testid="quick-waiting"
      className="animate-fade-in rounded-2xl bg-[var(--night-900)] border-2 border-[var(--line)] h-24 short:h-20 px-2.5 lg:px-3.5 flex items-center gap-3"
    >
      <Places accepted={Math.min(status.searching, 4)} className="h-18 short:h-16" />
      <div className="flex-1 min-w-0">
        <div role="status" className="text-sm lg:text-base font-bold leading-snug">
          {connected ? found(status.searching, isLate(status, now)) : t('جاري الاتصال...')}
        </div>
        <div className="flex items-baseline gap-3 text-xl lg:text-2xl leading-tight font-bold tabular-nums text-[#f0c662]">
          <bdi dir="ltr">{clock(now - status.waitingSince)}</bdi>
          <bdi dir="ltr" className="flex items-center gap-1 text-base text-[#d9c7a4]">
            <Users aria-hidden="true" className="w-4 h-4" />
            {Math.min(status.searching, 4)}/4
          </bdi>
        </div>
      </div>
      <button
        type="button"
        data-testid="quick-leave"
        onClick={onLeave}
        className="btn-sand h-11 px-4 mb-0.5 rounded-xl text-sm font-bold cursor-pointer"
      >
        {t('إلغاء')}
      </button>
    </div>
  );
};

interface NobodyDialogProps {
  status: QuickStatus;
  /** An open table of real people, if there is one. */
  table?: PublicRoomSummary;
  onJoinTable: (room: PublicRoomSummary) => void;
  onBots: () => void;
  onOpenTable: () => void;
  onKeepWaiting: () => void;
}

/** After waiting a while without a table: the truth, and what else there is to do. */
export const NobodyDialog: React.FC<NobodyDialogProps> = ({
  status,
  table,
  onJoinTable,
  onBots,
  onOpenTable,
  onKeepWaiting,
}) => {
  if (!isLate(status, useNow())) return null;
  const alone = status.searching < 2;
  const option = 'h-13 short:h-12 px-4 rounded-xl text-base font-bold flex items-center justify-center gap-2.5 cursor-pointer';
  return (
    <LobbyDialog
      title={alone ? t('ما فيه أحد الحين') : t('ما اكتملت الجلسة')}
      testId="quick-nobody"
      maxWidth="max-w-sm short:max-w-lg"
      onClose={onKeepWaiting}
    >
      <p role="status" className="mb-4 short:mb-3 text-base font-semibold leading-relaxed">
        {alone ? t('ما لقينا أحد يدوّر صكة. تقدر تنتظر، أو تلعب بطريقة ثانية.') : found(status.searching, true)}
      </p>
      <div className="grid gap-3 short:grid-cols-2 short:*:last:odd:col-span-2 mb-1">
        <button type="button" data-testid="quick-keep" onClick={onKeepWaiting} className={`btn-go ${option}`}>
          <Hourglass className="w-5 h-5" />
          {t('أكمل الانتظار')}
        </button>
        {table && (
          <button type="button" data-testid="quick-join-table" onClick={() => onJoinTable(table)} className={`btn-sand ${option}`}>
            <DoorOpen className="w-5 h-5 shrink-0" />
            <span className="truncate">{t('ادخل جلسة {0}', table.hostName)}</span>
            <bdi dir="ltr" className="font-semibold">
              {table.playerCount}/4
            </bdi>
          </button>
        )}
        <button type="button" data-testid="quick-open-table" onClick={onOpenTable} className={`btn-sand ${option}`}>
          <Users className="w-5 h-5" />
          {t('افتح جلسة لأصحابك')}
        </button>
        <button type="button" data-testid="quick-bots" onClick={onBots} className={`btn-night ${option}`}>
          <Bot className="w-5 h-5" />
          {t('العب ضد الكمبيوتر')}
        </button>
      </div>
    </LobbyDialog>
  );
};
