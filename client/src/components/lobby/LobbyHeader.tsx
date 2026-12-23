import React, { useState } from 'react';
import type { Me } from '@kammelhom/engine';
import { BookOpen, LogIn, MessageSquareWarning, Settings, Undo2, Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from '../../audio/sounds';
import { setLang, t, useLang } from '../../i18n';
import type { UserAccount } from '../../net/useGameSocket';
import { Avatar } from './LobbyParts';

interface LobbyHeaderProps {
  name: string;
  avatarUrl?: string;
  connected: boolean;
  stats?: UserAccount['stats'];
  dev?: { realGame?: string };
  /** Absent when signed in, or when there is no way to. */
  onSignIn?: () => void;
  onAccount: () => void;
  onSettings: () => void;
  onReport: () => void;
  onHowTo: () => void;
}

const button = 'btn-night h-11 min-w-11 rounded-xl flex items-center justify-center gap-1.5 text-sm font-bold whitespace-nowrap cursor-pointer';

/** Who is playing, and everything that is not about starting a match. */
export const LobbyHeader: React.FC<LobbyHeaderProps> = ({
  name,
  avatarUrl,
  connected,
  stats,
  dev,
  onSignIn,
  onAccount,
  onSettings,
  onReport,
  onHowTo,
}) => {
  const lang = useLang();
  const [muted, setMuted] = useState(soundEngine.muted);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.muted = next;
    if (next) soundEngine.cancelAll();
  };

  return (
    <header className="topbar-surface shrink-0 py-2 short:py-1.5">
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-3 max-[375px]:gap-1">
        <button
          type="button"
          data-testid="lobby-me"
          onClick={onAccount}
          className="lobby-quiet -ms-1 ps-1 pe-2 min-h-12 rounded-xl flex items-center gap-2.5 max-[375px]:gap-1.5 max-[375px]:pe-0 min-w-0 text-start cursor-pointer"
        >
          <span className="sr-only">{t('حسابك')}</span>
          <Avatar name={name} url={avatarUrl} />
          <span className="min-w-0 leading-tight text-[#f8ebcf]">
            <bdi className="block text-sm sm:text-base font-bold truncate">{name}</bdi>
            <span role="status" className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-[#d9c7a4] whitespace-nowrap">
              <span
                className={`w-2 h-2 rounded-full ${connected ? 'bg-lime-400' : 'bg-amber-300 animate-pulse motion-reduce:animate-none'}`}
              />
              {connected ? t('متصل') : t('جاري الاتصال...')}
              {connected && stats && stats.played > 0 && (
                <span className={`text-[#f0c662] ${onSignIn ? 'max-sm:hidden' : ''}`}>
                  {t('فوز')} {stats.wins}
                </span>
              )}
            </span>
          </span>
        </button>

        {/* Held sideways there is no room for it above the buttons */}
        <img
          src="assets/kammelhom-logo.svg"
          alt=""
          draggable={false}
          className="hidden sm:short:block h-12 w-auto shrink-0"
        />

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {dev && (
            <>
              <span
                data-testid="dev-marker"
                className="px-1.5 rounded-md bg-[#f8ebcf] text-xs font-bold leading-5 text-[var(--night-700)]"
              >
                dev
              </span>
              {dev.realGame && (
                <a href={dev.realGame} data-testid="dev-back" aria-label={t('ارجع للعبة')} className={`${button} lg:px-3`}>
                  <Undo2 className="w-5 h-5 rtl:-scale-x-100" />
                  <span className="hidden lg:inline">{t('ارجع للعبة')}</span>
                </a>
              )}
            </>
          )}
          {onSignIn && (
            <button
              type="button"
              data-testid="lobby-signin"
              onClick={onSignIn}
              className="btn-sand h-11 px-3 max-[375px]:px-2 rounded-xl flex items-center gap-1.5 text-sm font-bold whitespace-nowrap cursor-pointer"
            >
              <LogIn className="w-5 h-5 rtl:rotate-180 max-lg:hidden" />
              <span className="lg:hidden">{t('سوّ حساب')}</span>
              <span className="max-lg:hidden">{t('ادخل أو سوّ حساب')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="lobby-howto"
            aria-label={t('كيف تلعب')}
            onClick={onHowTo}
            className={`${button} lg:px-3 max-sm:hidden`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="hidden lg:inline">{t('كيف تلعب')}</span>
          </button>
          <button type="button" data-testid="lobby-report" onClick={onReport} className={`${button} px-3 max-sm:hidden`}>
            <MessageSquareWarning className="w-5 h-5" />
            {t('بلاغ أو اقتراح')}
          </button>
          <button
            type="button"
            data-testid="lobby-language-btn"
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
            lang={lang === 'ar' ? 'en' : 'ar'}
            aria-label={lang === 'ar' ? 'English' : 'العربية'}
            className={`${button} lg:px-3`}
          >
            <span className="lg:hidden">{lang === 'ar' ? 'EN' : 'ع'}</span>
            <span className="hidden lg:inline">{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
          <button
            type="button"
            data-testid="lobby-settings-btn"
            aria-label={t('الإعدادات')}
            onClick={onSettings}
            className={`${button} lg:px-3`}
          >
            <Settings className="w-5 h-5" />
            <span className="hidden lg:inline">{t('الإعدادات')}</span>
          </button>
          <button type="button" onClick={toggleMute} className={button} aria-label={t('الصوت')} aria-pressed={!muted}>
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </header>
  );
};
