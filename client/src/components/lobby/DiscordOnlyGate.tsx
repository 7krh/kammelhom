import React from 'react';
import { Gamepad2 } from 'lucide-react';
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
      <div
        className="animate-modal-in relative w-full max-w-md mt-12 rounded-[28px] p-8 pt-24 text-center shadow-[0_24px_65px_rgba(64,42,16,0.45)] border-2 border-[#c9973a]"
        style={{
          background: 'linear-gradient(180deg, var(--night-400) 0%, var(--night-500) 38%, var(--night-700) 100%)',
        }}
      >
        <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-56 pointer-events-none select-none drop-shadow-[0_12px_20px_rgba(0,0,0,0.4)]">
          <img
            src="/assets/kammelhom-logo.webp"
            alt={t('كمّلهم')}
            draggable={false}
            className="w-full h-auto object-contain"
          />
        </div>

        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-[#5865F2] flex items-center justify-center shadow-lg">
          <Gamepad2 className="w-8 h-8 text-white" />
        </div>

        <h1 className="text-2xl font-bold text-[#fff5e2] mb-2">
          {t('كمّلهم متاح داخل ديسكورد فقط')}
        </h1>
        <p className="text-sm font-semibold text-[#e8d6b9] leading-relaxed">
          {t('افتح اللعبة من قائمة الأنشطة داخل أي قناة صوتية في ديسكورد.')}
        </p>
      </div>
    </div>
  );
};
