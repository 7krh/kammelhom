import React from 'react';
import { Github } from 'lucide-react';
import { dir, t } from '../../i18n';
import { DiscordMark } from './LobbyParts';

/** The app links of the website. Each is left out while the site has no address for it. */
export interface SiteApp {
  discordClientId?: string;
  sourceUrl?: string;
}

const link =
  'lobby-quiet min-h-11 px-3 rounded-xl flex items-center gap-2 whitespace-nowrap underline-offset-4 hover:underline';

/** Below the menu on the website. Not inside Discord, where a link cannot open a new tab. */
export const LobbyFooter: React.FC<{ app: SiteApp }> = ({ app }) => {
  const page = (name: string) => (dir() === 'rtl' ? name : `${name}#en`);
  const out = { target: '_blank', rel: 'noopener', className: link };
  return (
    // Held sideways the menu fills the screen, and the settings have the privacy and terms pages
    <footer data-testid="lobby-footer" className="footer-surface shrink-0 mt-auto text-[#f8ebcf] short:hidden">
      <div className="lobby-weave" />
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 py-3 flex flex-col lg:flex-row items-center justify-between gap-x-6 gap-y-1">
        <p className="text-center lg:text-start leading-snug">
          <span className="text-lg font-bold">{t('كمّلهم')}</span>{' '}
          <span className="ms-1.5 text-sm font-semibold text-[#d9c7a4]">{t('بلوت سعودي مجاني، بدون إعلانات')}</span>
        </p>
        <nav aria-label={t('روابط')} className="flex flex-wrap items-center justify-center text-sm font-bold">
          {app.discordClientId && (
            <a href={`https://discord.com/oauth2/authorize?client_id=${app.discordClientId}`} {...out}>
              <DiscordMark />
              {t('أضفها لديسكورد')}
            </a>
          )}
          {app.sourceUrl && (
            <a href={app.sourceUrl} {...out}>
              <Github className="w-5 h-5 shrink-0" />
              {t('الكود المصدري')}
            </a>
          )}
          <a href={page('privacy.html')} {...out}>
            {t('الخصوصية')}
          </a>
          <a href={page('terms.html')} {...out}>
            {t('الشروط')}
          </a>
        </nav>
      </div>
    </footer>
  );
};
