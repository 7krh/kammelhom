import React from 'react';
import { t } from '../../i18n';
import { LobbyDialog } from '../lobby/LobbyParts';
import { startHints } from '../../gameplay/firstHints';

const KEY = 'kammelhom_knows';
export const wasAsked = (): boolean => localStorage.getItem(KEY) !== null;

/** Asked once, before the first match. */
export const Beginner: React.FC<{ onAnswer: (knows: boolean) => void; onClose: () => void }> = ({ onAnswer, onClose }) => {
  const answer = (knows: boolean) => {
    localStorage.setItem(KEY, '1');
    if (!knows) startHints();
    onAnswer(knows);
  };
  return (
    <LobbyDialog title={t('تعرف تلعب بلوت؟')} testId="beginner-dialog" maxWidth="max-w-sm" onClose={onClose}>
      <div className="flex flex-col gap-4 text-base font-semibold leading-relaxed">
        <p>{t('إذا جديد عليها، نعلمك أول، وتبدأ بلعب محدود: اللعبة تمنع الورقة الغلط.')}</p>
        <button type="button" data-testid="beginner-yes" onClick={() => answer(true)} className="btn-go h-14 rounded-xl text-lg font-bold cursor-pointer">
          {t('أعرف، يلا نلعب')}
        </button>
        <button type="button" data-testid="beginner-no" onClick={() => answer(false)} className="btn-sand h-12 mb-1 rounded-xl font-bold cursor-pointer">
          {t('لا، علّموني')}
        </button>
      </div>
    </LobbyDialog>
  );
};
