import React from 'react';
import type { TablePreferences } from '@kammelhom/engine';
import { useSettings } from '../../settings';
import { setLang, t, useLang } from '../../i18n';
import { Choice, Options } from '../lobby/LobbyParts';
import { Hint } from './SettingsParts';
import type { SectionProps } from './SoundSettings';

const RUGS: Array<[TablePreferences['rug'], string, string, string]> = [
  ['red', 'أحمر', '#9c2721', '#741714'],
  ['green', 'أخضر', '#2f6140', '#1d4229'],
  ['blue', 'أزرق', '#2a4f79', '#1a3454'],
];

/** The rug of the table, small. */
const RugPicture: React.FC<{ color: string; deep: string }> = ({ color, deep }) => (
  <svg viewBox="0 0 84 72" className="w-full" aria-hidden="true">
    <rect x="1" y="1" width="82" height="70" rx="3" fill="#e6d3a6" stroke="#140d08" strokeWidth="2" />
    {[8, 25, 42, 59, 76].flatMap((x) => [7, 65].map((y) => <path key={`${x} ${y}`} d={`M${x} ${y - 4}l4 4-4 4-4-4z`} fill={deep} />))}
    {[21.5, 36, 50.5].flatMap((y) => [8, 76].map((x) => <path key={`${x} ${y}`} d={`M${x} ${y - 4}l4 4-4 4-4-4z`} fill={deep} />))}
    <rect x="14" y="13" width="56" height="46" fill={color} stroke="#140d08" strokeWidth="2" />
    {[16, 38].map((y) => (
      <g key={y}>
        <path d={`M15 ${y}h54v10H15z`} fill="#2a211a" />
        {[15, 24, 33, 42, 51, 60].map((x) => (
          <React.Fragment key={x}>
            <path d={`M${x} ${y + 10}l4.5-9 4.5 9z`} fill="#e3ac36" />
            <path d={`M${x + 2.5} ${y + 10}l2-4 2 4z`} fill={deep} />
          </React.Fragment>
        ))}
      </g>
    ))}
    {[32, 54].flatMap((y) => [21, 31.5, 42, 52.5, 63].map((x) => <path key={`${x} ${y}`} d={`M${x} ${y - 2.5}l2 2.5-2 2.5-2-2.5z`} fill="#f8ebcf" />))}
  </svg>
);

export const LookSettings: React.FC<Pick<SectionProps, 'onSave'>> = ({ onSave }) => {
  const { motion, rug } = useSettings();
  const lang = useLang();
  return (
    <>
      <Options label={t('لون البساط')} className="grid-cols-3">
        {RUGS.map(([id, name, color, deep]) => (
          <button
            key={id}
            type="button"
            data-testid={`rug-${id}`}
            aria-pressed={rug === id}
            onClick={() => onSave({ rug: id })}
            className="rug-choice p-2 pb-1.5 flex flex-col items-center gap-1 text-sm font-bold cursor-pointer"
          >
            <RugPicture color={color} deep={deep} />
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
