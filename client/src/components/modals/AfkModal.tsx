import React from 'react';
import { dir, t } from '../../i18n';
import { useDialog } from './useDialog';

interface AfkModalProps {
  onReturn: () => void;
}

export const AfkModal: React.FC<AfkModalProps> = ({ onReturn }) => {
  const dialog = useDialog(true);

  return (
    <div className="animate-fade-in absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/60 flex items-center justify-center p-10">
      <div
        {...dialog}
        aria-labelledby="afk-title"
        dir={dir()}
        className="paper animate-pop-in w-[860px] px-12 py-10 text-center"
      >
        <h2 id="afk-title" className="text-[42px] font-bold">
          {t('راح وقتك')}
        </h2>

        <p className="text-[32px] font-semibold leading-relaxed mt-4 mb-9">
          {t('الكمبيوتر يلعب عنك لين ترجع')}
        </p>

        <button
          type="button"
          onClick={onReturn}
          className="btn-go mx-auto min-h-[calc(44px*var(--px))] px-14 py-5 rounded-3xl font-bold text-[36px] cursor-pointer"
        >
          {t('العودة للعب')}
        </button>
      </div>
    </div>
  );
};
