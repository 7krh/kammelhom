import React from 'react';
import type { TablePreferences } from '@kammelhom/engine';
import { useSettings } from '../../settings';
import { setLang, t, useLang } from '../../i18n';
import { Choice, Options } from '../lobby/LobbyParts';
import { Hint } from './SettingsParts';
import type { SectionProps } from './SoundSettings';

const RUGS: Array<[TablePreferences['rug'], string]> = [
  ['red', 'أحمر'],
  ['green', 'أخضر'],
  ['blue', 'أزرق'],
  ['black', 'أسود'],
];

export const LookSettings: React.FC<Pick<SectionProps, 'onSave'>> = ({ onSave }) => {
  const { motion, rug } = useSettings();
  const lang = useLang();
  return (
    <>
      <Options label={t('لون البساط')} className="grid-cols-4">
        {RUGS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            data-testid={`rug-${id}`}
            aria-pressed={rug === id}
            onClick={() => onSave({ rug: id })}
            className="rug-choice p-2 pb-1.5 flex flex-col items-center gap-1 text-sm font-bold cursor-pointer"
          >
            <img src={`assets/look/pick-${id}.webp`} alt="" width={212} height={161} className="w-full h-auto rounded-sm" />
            {t(name)}
          </button>
        ))}
      </Options>
      <div className="flex flex-col gap-2">
        <Options label={t('الحركة')} className="grid-cols-2">
          <Choice data-testid="motion-full" selected={motion === 'full'} onClick={() => onSave({ motion: 'full' })} className="h-12">
            {t('كاملة')}
          </Choice>
          <Choice data-testid="motion-calm" selected={motion === 'calm'} onClick={() => onSave({ motion: 'calm' })} className="h-12">
            {t('هادية')}
          </Choice>
        </Options>
        {motion === 'calm' && <Hint>{t('الورق يتحرك، بدون المؤثرات الكبيرة')}</Hint>}
      </div>
      <Options label={t('اللغة')} className="grid-cols-2">
        <Choice data-testid="lang-ar" lang="ar" selected={lang === 'ar'} onClick={() => setLang('ar')} className="h-12">
          العربية
        </Choice>
        <Choice data-testid="lang-en" lang="en" selected={lang === 'en'} onClick={() => setLang('en')} className="h-12">
          English
        </Choice>
      </Options>
    </>
  );
};
