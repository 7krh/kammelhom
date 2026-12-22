import React from 'react';
import { dir, t } from '../../i18n';

/**
 * Shown in production when someone opens the site outside of Discord.
 * Enforces that Kammelhom is a Discord-Activity-only experience.
 */
export const DiscordOnlyGate: React.FC = () => {
  return (
    <div
      dir={dir()}
      data-testid="discord-only-gate"
      className="kammelhom-lobby-bg min-h-screen w-screen flex items-center justify-center p-6"
    >
      <div className="animate-modal-in w-full max-w-md flex flex-col items-center gap-6 text-center">
        <img
          src="/assets/kammelhom-logo.webp"
          alt={t('كمّلهم')}
          draggable={false}
          className="lobby-logo w-auto"
        />
        <div className="lobby-panel">
          <div className="lobby-weave" />
          <div className="p-6">
            <h1 className="text-2xl font-bold mb-2">{t('كمّلهم متاح داخل ديسكورد فقط')}</h1>
            <p className="text-base font-semibold text-[#d9c7a4] leading-relaxed">
              {t('افتح اللعبة من قائمة الأنشطة داخل أي قناة صوتية في ديسكورد.')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
