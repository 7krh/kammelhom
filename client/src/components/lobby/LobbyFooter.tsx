import React from 'react';
import { Github } from 'lucide-react';
import { BookOpen, LifeBuoy, Palette } from '../Icons';
import { dir, t } from '../../i18n';
import { DiscordMark, NewDot } from './LobbyParts';

/** The app links of the website. Each is left out while the site has no address for it. */
export interface SiteApp {
  discordClientId?: string;
  sourceUrl?: string;
}

const link =
  'lobby-quiet min-h-11 px-3 rounded-xl flex items-center gap-2 whitespace-nowrap underline-offset-4 hover:underline';

const button = 'btn-sand flex-1 lg:flex-none h-11 px-2 sm:px-5 rounded-xl flex items-center justify-center gap-2 text-sm font-bold whitespace-nowrap cursor-pointer';

interface LobbyFooterProps {
  /** Not set inside Discord, where a link cannot open a new tab. */
  app?: SiteApp;
  /** Support has an answer they have not read. */
  unread: boolean;
  onSupport: () => void;
  onHowTo: () => void;
  /** Cards, rug and place. */
  onLooks: () => void;
}

/** Below the menu: help, and the pages beside the game. */
export const LobbyFooter: React.FC<LobbyFooterProps> = ({ app, unread, onSupport, onHowTo, onLooks }) => {
  const page = (name: string) => (dir() === 'rtl' ? name : `${name}#en`);
  const out = { target: '_blank', rel: 'noopener', className: link };
  return (
    // Held sideways the menu fills the screen, and the settings have all of this
    <footer data-testid="lobby-footer" className="shrink-0 mt-auto bg-[var(--night-700)] border-t-2 border-[var(--line)] text-[#f8ebcf] short:hidden">
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 py-2.5 flex flex-col lg:flex-row items-center justify-between gap-x-6 gap-y-1">
        <div className="w-full max-w-md lg:w-auto lg:order-2 flex gap-2 sm:gap-2.5">
          <button type="button" data-testid="lobby-howto" data-sound="open" onClick={onHowTo} className={button}>
            <BookOpen className="w-5 h-5 shrink-0" />
            {t('كيف تلعب')}
          </button>
          <button type="button" data-testid="lobby-looks" data-sound="open" onClick={onLooks} className={button}>
            <Palette className="w-5 h-5 shrink-0" />
            {t('المظهر')}
          </button>
          <button type="button" data-testid="lobby-support" data-sound="open" onClick={onSupport} className={button}>
            <LifeBuoy className="w-5 h-5 shrink-0" />
            {t('الدعم')}
            {unread && <NewDot />}
          </button>
        </div>
        <p className="lg:order-1 max-lg:mt-1 text-center lg:text-start leading-snug">
          <span className="text-lg font-bold">{t('كمّلهم')}</span>{' '}
          <span className="ms-1.5 text-sm font-semibold text-[#d9c7a4]">{t('بلوت مجاني، بدون إعلانات')}</span>
        </p>
        {app && <nav aria-label={t('روابط')} className="lg:order-3 flex flex-wrap items-center justify-center text-sm font-bold">
          {app.discordClientId && (
            <a href="/discord" {...out}>
              <DiscordMark />
              Discord
            </a>
          )}
          {app.sourceUrl && (
            <a href={app.sourceUrl} {...out}>
              <Github className="icon w-5 h-5 shrink-0 fill-current" />
              GitHub
            </a>
          )}
          {/* Search engines find the guide through this link: they read the menu, not the page before it */}
          <a href={dir() === 'rtl' ? 'baloot.html' : 'baloot-en.html'} {...out}>
            {t('طريقة البلوت')}
          </a>
          <a href={page('privacy.html')} {...out}>
            {t('الخصوصية')}
          </a>
          <a href={page('terms.html')} {...out}>
            {t('الشروط')}
          </a>
        </nav>}
      </div>
    </footer>
  );
};
