import React from 'react';
import { BookOpen, ChevronLeft, Inbox, PenLine, type LucideIcon } from 'lucide-react';
import { t } from '../../i18n';
import { NewDot, SiteLinks, SUPPORT_MAIL } from '../lobby/LobbyParts';
import type { SupportStart } from '../support/SupportWindow';

interface SupportSettingsProps {
  unread: boolean;
  inDiscord: boolean;
  onSupport: (start: SupportStart) => void;
  onHowTo: () => void;
}

/** Help from everywhere, also where the menu has no room for it. */
export const SupportSettings: React.FC<SupportSettingsProps> = ({ unread, inDiscord, onSupport, onHowTo }) => {
  const rows: [string, string, LucideIcon, () => void][] = [
    ['settings-support-write', 'اكتب لنا', PenLine, () => onSupport('write')],
    ['settings-support-mine', 'رسايلك', Inbox, () => onSupport('mine')],
    ['settings-howto', 'كيف تلعب', BookOpen, onHowTo],
  ];
  return (
    <>
      <div className="-mt-2">
        {rows.map(([id, name, Icon, open]) => (
          <button
            key={id}
            type="button"
            data-testid={id}
            data-sound="open"
            onClick={open}
            className="lobby-switch w-full min-h-14 py-2 flex items-center gap-3 rounded-lg text-base font-bold text-start cursor-pointer border-b border-[var(--night-400)] last:border-0"
          >
            <Icon className="w-5 h-5 shrink-0" />
            <span className="flex-1 flex items-center gap-2">
              {t(name)}
              {id === 'settings-support-mine' && unread && <NewDot />}
            </span>
            <ChevronLeft className="w-5 h-5 shrink-0 ltr:rotate-180" />
          </button>
        ))}
      </div>
      <p className="text-sm font-semibold text-[#d9c7a4] leading-relaxed">
        {t('ما تقدر تدخل حسابك؟ اكتب لنا على')} <bdi className="select-all font-bold text-[#f8ebcf]">{SUPPORT_MAIL}</bdi>
      </p>
      {!inDiscord && <SiteLinks className="mt-auto text-[#d9c7a4]" />}
    </>
  );
};
