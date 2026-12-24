import React, { useState } from 'react';
import { Megaphone, X } from 'lucide-react';
import type { SiteMessage } from '@kammelhom/engine';
import { t, useLang } from '../i18n';

const CLOSED = 'kammelhom_notice_closed';

/** The message from the people who run the game. Closed, it stays away until it changes. */
export const SiteNotice: React.FC<{ message: SiteMessage | null }> = ({ message }) => {
  const lang = useLang();
  const [closed, setClosed] = useState(() => localStorage.getItem(CLOSED));
  const id = JSON.stringify([message?.ar, message?.en]);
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
