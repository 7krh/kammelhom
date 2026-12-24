import React, { useState } from 'react';
import { Megaphone, X } from 'lucide-react';
import { FOREVER, type SiteMessage, type StaffMessage } from '@kammelhom/engine';
import { t, useLang } from '../i18n';
import { api } from '../online/api';
import { dayAndTime } from '../online/text';

const CLOSED = 'kammelhom_notice_closed';

const ABOUT: Record<StaffMessage['kind'], string> = {
  tell: 'رسالة لك من الإدارة',
  warn: 'إنذار من الإدارة',
  points: 'تعدّلت نقاطك في التنافسي',
  resetRank: 'بدت رتبتك من جديد',
  ban: 'انوقف لعبك مع الناس',
  mute: 'انمنعت من الكتابة',
  rankedBan: 'انمنعت من التنافسي',
};

/** What the people who run the game wrote to this player. Stays until it is closed. */
export const StaffNote: React.FC<{ told: StaffMessage; onClosed: () => void }> = ({ told, onClosed }) => {
  const [busy, setBusy] = useState(false);
  const { kind, text, until } = told;
  return (
    <aside aria-label={t(ABOUT[kind])} data-testid="staff-note" className="lobby-in shrink-0 w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 pt-3">
      <div className="lobby-panel rounded-2xl! px-4 py-3 flex flex-wrap items-center gap-3 text-sm sm:text-base font-bold">
        <Megaphone className="w-5 h-5 shrink-0" aria-hidden="true" />
        <div role="status" className="flex-1 min-w-[12rem] leading-relaxed">
          <p className="text-[#f0c662]">
            {t(ABOUT[kind])}
            {until !== undefined && ` ${until >= FOREVER ? t('للأبد') : t('إلى {0}', dayAndTime(until))}`}
          </p>
          <p dir="auto" className="break-words">{text}</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await api('POST', '/me/told', { id: told.id });
            setBusy(false);
            onClosed();
          }}
          className="btn-sand min-h-11 px-5 rounded-xl text-sm font-bold cursor-pointer"
        >
          {t('فهمت')}
        </button>
      </div>
    </aside>
  );
};

/** The message from the people who run the game. Closed, it stays away until it changes. */
export const SiteNotice: React.FC<{ message: SiteMessage | null }> = ({ message }) => {
  const lang = useLang();
  const [closed, setClosed] = useState(() => localStorage.getItem(CLOSED));
  const id = JSON.stringify([message?.ar, message?.en, message?.until]);
  if (!message || closed === id) return null;
  return (
    <aside aria-label={t('رسالة من كمّلهم')} data-testid="site-notice" className="lobby-in shrink-0 w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 pt-3">
      <div className="lobby-panel rounded-2xl! ps-4 pe-1.5 py-1.5 flex items-center gap-3 text-sm sm:text-base font-bold">
        <Megaphone className="w-5 h-5 shrink-0" aria-hidden="true" />
        <p role="status" dir="auto" className="flex-1 min-w-0 break-words leading-relaxed">{message[lang]}</p>
        <button
          type="button"
          aria-label={t('إغلاق')}
          onClick={() => {
            localStorage.setItem(CLOSED, id);
            setClosed(id);
          }}
          className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </aside>
  );
};
