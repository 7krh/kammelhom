import React from 'react';
import type { Me } from '@kammelhom/engine';
import { LogIn, Settings, Undo2, Volume2, VolumeX } from '../Icons';
import { Logo } from '../Logo';
import { setLang, t, useLang } from '../../i18n';
import { useLiveResting } from '../../net/resting';
import type { UserAccount } from '../../net/useGameSocket';
import { toggleMuted, useMuted } from '../settings/useMuted';
import { Avatar, NewDot } from './LobbyParts';

interface LobbyHeaderProps {
  name: string;
  avatarUrl?: string;
  connected: boolean;
  stats?: UserAccount['stats'];
  dev?: { realGame?: string };
  /** Absent when signed in, or when there is no way to. */
  onSignIn?: () => void;
  onAccount: () => void;
  /** Support has an answer they have not read. It is in the settings. */
  unread: boolean;
  onSettings: () => void;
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
  unread,
  onSettings,
}) => {
  const lang = useLang();
  const muted = useMuted();
  const resting = useLiveResting();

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
          <span className="me-face relative shrink-0">
            <Avatar name={name} url={avatarUrl} />
            <span className="face-ring" aria-hidden="true" />
          </span>
          <span className="min-w-0 leading-tight text-[#f8ebcf]">
            <bdi className="block text-sm sm:text-base font-bold truncate">{name}</bdi>
            <span role="status" className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-[#d9c7a4] whitespace-nowrap">
              <span
                className={`w-2 h-2 rounded-full ${connected ? 'bg-lime-400' : 'bg-amber-300 animate-pulse motion-reduce:animate-none'}`}
              />
              {connected ? t('متصل') : t(resting ? 'اللعب متوقف شوي' : 'جاري الاتصال...')}
              {connected && stats && stats.played > 0 && (
                <span className={`text-[#f0c662] ${onSignIn ? 'max-sm:hidden' : ''}`}>
                  {t('فوز')} {stats.wins}
                </span>
              )}
            </span>
          </span>
        </button>

        {/* Held sideways there is no room for it above the buttons */}
        <Logo hidden className="hidden sm:short:block h-12" />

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
              <LogIn className="w-5 h-5 rtl:-scale-x-100 max-lg:hidden" />
              <span className="lg:hidden">{t('سوّ حساب')}</span>
              <span className="max-lg:hidden">{t('ادخل أو سوّ حساب')}</span>
            </button>
          )}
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
            aria-label={unread ? `${t('الإعدادات')} (${t('وصلك رد')})` : t('الإعدادات')}
            onClick={onSettings}
            className={`${button} relative lg:px-3`}
          >
            {unread && <NewDot className="absolute -top-1 -end-1" />}
            <Settings className="w-5 h-5" />
            <span className="hidden lg:inline">{t('الإعدادات')}</span>
          </button>
          <button type="button" onClick={toggleMuted} className={`${button} ${onSignIn ? 'max-sm:hidden' : ''}`} aria-label={t('الصوت')} aria-pressed={!muted}>
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </header>
  );
};
