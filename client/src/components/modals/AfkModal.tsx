import React, { useEffect, useState } from 'react';
import { dir, t } from '../../i18n';
import { useDialog } from './useDialog';

interface AfkModalProps {
  afkUntil: number;
  onReturn: () => void;
}

export const AfkModal: React.FC<AfkModalProps> = ({ afkUntil, onReturn }) => {
  const [now, setNow] = useState(Date.now());
  const dialog = useDialog(true);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const secs = Math.max(0, Math.ceil((afkUntil - now) / 1000));

  return (
    <div className="animate-fade-in absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/60 flex items-center justify-center p-10">
      <div
        {...dialog}
        aria-labelledby="afk-title"
        dir={dir()}
        className="paper animate-pop-in w-[860px] px-12 py-10 text-center"
      >
        <h2 id="afk-title" className="text-[42px] font-bold">
          {t('تجاوزت الفترة المسموحة')}
        </h2>

        <p className="text-[32px] font-semibold leading-relaxed mt-4 mb-9">
          {t('لقد تجاوزت الفترة المسموحة بها دون أن تلعب، تم استبدالك بلاعب كمبيوتر، وسيتم حجز المقعد لمدة 60 ثانية')}
        </p>

        <button
          type="button"
          onClick={onReturn}
          className="btn-go mx-auto px-14 py-5 rounded-3xl font-bold text-[36px] flex items-center justify-center gap-5 cursor-pointer"
        >
          <span>{t('العودة للعب')}</span>
          <span className="w-16 h-16 rounded-full bg-[var(--night-700)] text-[30px] text-[#ffd56b] flex items-center justify-center">
            {secs}
          </span>
        </button>
      </div>
    </div>
  );
};
