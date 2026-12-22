import React, { useEffect, useState } from 'react';
import { dir, t } from '../../i18n';

interface AfkModalProps {
  afkUntil: number;
  onReturn: () => void;
}

export const AfkModal: React.FC<AfkModalProps> = ({ afkUntil, onReturn }) => {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const secs = Math.max(0, Math.ceil((afkUntil - now) / 1000));

  return (
    <div className="absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/55 flex items-center justify-center p-10">
      <div
        dir={dir()}
        className="animate-pop-in relative bg-[#f7ead1] border-4 border-[#e5d2ab] rounded-[36px] px-12 pt-16 pb-10 w-[860px] text-center shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
      >
        <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-white border-2 border-stone-200 rounded-2xl px-10 py-3 shadow-lg text-[30px] font-black text-slate-800 whitespace-nowrap">
          {t('تجاوزت الفترة المسموحة')}
        </div>

        <p className="text-[32px] font-extrabold text-slate-800 leading-relaxed mt-3 mb-10">
          {t('لقد تجاوزت الفترة المسموحة بها دون أن تلعب، تم استبدالك بلاعب كمبيوتر، وسيتم حجز المقعد لمدة 60 ثانية')}
        </p>

        <button
          type="button"
          onClick={onReturn}
          className="btn-go mx-auto px-14 py-5 rounded-3xl text-white font-black text-[34px] flex items-center justify-center gap-5 cursor-pointer active:scale-95 transition"
        >
          <span>{t('العودة للعب')}</span>
          <span className="w-16 h-16 rounded-full bg-black/75 border-3 border-lime-300 text-[28px] font-black text-white flex items-center justify-center">
            {secs}
          </span>
        </button>
      </div>
    </div>
  );
};
