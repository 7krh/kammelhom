import React, { useEffect, useRef, useState } from 'react';
import { QUICK_NOBODY_MS, type QuickStatus } from '@kammelhom/engine';
import { Bot, DoorOpen, Hourglass, User, Users } from '../Icons';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { soundEngine } from '../../audio/sounds';
import { clock, useNow } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, LobbyDialog } from './LobbyParts';

/** What is true right now. Bots are never counted as people. */
const found = (searching: number) => {
  if (searching >= 3) return t('ثلاثة في البحث، باقي لاعب واحد');
  if (searching === 2) return t('اثنين في البحث، باقي لاعبين');
  return t('ما فيه أحد غيرك الحين');
};
const isLate = (status: QuickStatus, now: number) => now - status.waitingSince >= QUICK_NOBODY_MS;

/** The rug with its four cushions. The player sits at the bottom, and once all are in everyone gets a card. */
const Seats: React.FC<{ people: number; seats: number; name: string; avatarUrl?: string }> = ({
  people,
  seats,
  name,
  avatarUrl,
}) => (
  <div className="quick-rug" data-full={seats === 4 || undefined} aria-hidden="true">
    <img src="assets/look/jalsa-pack.webp" alt="" draggable={false} className="quick-pack" />
    {[0, 1, 2, 3].map((i) => (
      <React.Fragment key={i}>
        {seats === 4 && <img src="assets/look/jalsa-pack.webp" alt="" draggable={false} className="quick-pack quick-card" />}
        {i < seats ? (
          <span key={i < people ? 'person' : 'computer'} className="quick-seat">
            {i === 0 ? (
              <Avatar name={name} url={avatarUrl} className="w-full h-full" />
            ) : i < people ? (
              <span className="jalsa-guest"><User /></span>
            ) : (
              <span className="jalsa-guest" data-computer><Bot /></span>
            )}
          </span>
        ) : (
          <span className="quick-seat" data-next={i === seats || undefined} />
        )}
      </React.Fragment>
    ))}
  </div>
);

interface QuickWaitingProps {
  status: QuickStatus;
  connected: boolean;
  name: string;
  avatarUrl?: string;
  /** The button that was here. It is pulled off like a cloth. */
  cover: React.ReactNode;
  onLeave: () => void;
}

/** Stands where the quick play button was, so the rest of the menu stays usable. */
export const QuickWaiting: React.FC<QuickWaitingProps> = ({ status, connected, name, avatarUrl, cover, onLeave }) => {
  const now = useNow();
  // Not again when the player comes back from another page
  const [justBegan] = useState(() => Date.now() - status.waitingSince < 1500);
  // The empty seats go to computers one by one, the last one just before the table opens
  const people = Math.min(status.searching, 4);
  const time = status.fillMs ? Math.min(1, (now - status.waitingSince) / status.fillMs) : 0;
  const seats = people + Math.floor((4 - people) * time);
  const seatsBefore = useRef(seats);
  useEffect(() => {
    if (seats > seatsBefore.current) soundEngine.playSeatTaken();
    seatsBefore.current = seats;
  }, [seats]);
  return (
    <div
      data-testid="quick-waiting"
      className="quick-wait h-24 short:h-20 pe-2.5 lg:pe-3.5 flex items-center gap-2 lg:gap-3"
    >
      <Seats people={people} seats={seats} name={name} avatarUrl={avatarUrl} />
      <div className="flex-1 min-w-0">
        <div role="status" className="text-sm lg:text-base font-bold leading-snug">
          {!connected ? t('جاري الاتصال...') : seats === 4 ? t('اكتملت الجلسة') : t('ندوّر لك لاعبين')}
        </div>
        <div className="text-xl lg:text-2xl leading-tight font-bold tabular-nums text-[#6b140f]">
          <bdi dir="ltr">{clock(now - status.waitingSince)}</bdi>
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
      {justBegan && cover}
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
        {alone ? t('ما لقينا أحد يدوّر صكة. تقدر تنتظر، أو تلعب بطريقة ثانية.') : found(status.searching)}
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
