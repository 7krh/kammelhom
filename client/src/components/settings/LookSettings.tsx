import React, { useState } from 'react';
import type { TablePreferences } from '@kammelhom/engine';
import { useSettings } from '../../settings';
import { loadLook } from '../cards/cardAssets';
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

type Looks = Pick<TablePreferences, 'look' | 'cardFaces' | 'cardBack' | 'rug'>;
/** A new one: its pictures here, its rules in packages/engine/src/preferences.ts, and its preview in assets/clean/pick. */
const LOOKS: { [K in Exclude<keyof Looks, 'rug'>]: { title: string; width: number; height: number; choices: Array<[Looks[K], string]> } } = {
  look: { title: 'المكان', width: 340, height: 220, choices: [['clean', 'كلاسيك'], ['camp', 'كشتة']] },
  cardFaces: { title: 'الورق', width: 340, height: 220, choices: [['classic', 'كلاسيك'], ['camp', 'كشتة']] },
  cardBack: { title: 'ظهر الورق', width: 340, height: 220, choices: [['black', 'أسود'], ['red', 'أحمر']] },
};

/** What was chosen while its pictures are on the way, also after the window was closed. */
let waiting: Partial<Looks> = {};
/** Somebody put everything back: a choice still on its way must not come after that. */
export const forgetPicks = () => void (waiting = {});

export const LookSettings: React.FC<Pick<SectionProps, 'onSave'>> = ({ onSave }) => {
  const now = useSettings();
  const { motion } = now;
  /** Chosen, but its pictures are still on the way. */
  const [coming, setComing] = useState<Partial<Looks>>({});
  const { rug } = { ...now, ...coming };
  const pick = async (patch: Partial<Looks>) => {
    const all = (waiting = { ...waiting, ...patch });
    setComing(all);
    await loadLook(all);
    if (waiting !== all) return setComing(waiting); // another one was chosen since, or everything was put back
    waiting = {};
    setComing({});
    onSave(all);
  };
  const lang = useLang();
  return (
    <>
      {(Object.keys(LOOKS) as Array<keyof typeof LOOKS>).map((kind) => {
        const { title, width, height, choices } = LOOKS[kind];
        return (
          <Options key={kind} label={t(title)} className="grid-cols-2">
            {choices.map(([id, name]) => (
              <button
                key={id}
                type="button"
                data-testid={`${kind}-${id}`}
                aria-pressed={{ ...now, ...coming }[kind] === id}
                onClick={() => void pick({ [kind]: id })}
                className="rug-choice p-2 pb-1.5 flex flex-col items-center gap-1 text-sm font-bold cursor-pointer"
              >
                <img src={`assets/clean/pick/${kind}-${id}.webp`} alt="" width={width} height={height} className="w-full h-auto rounded-lg" />
                {t(name)}
              </button>
            ))}
          </Options>
        );
      })}
      <Options label={t('لون البساط')} className="grid-cols-4">
        {RUGS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            data-testid={`rug-${id}`}
            aria-pressed={rug === id}
            onClick={() => void pick({ rug: id })}
            className="rug-choice p-2 pb-1.5 flex flex-col items-center gap-1 text-sm font-bold cursor-pointer"
          >
            <img src={`assets/look/pick-${id}.webp`} alt="" width={212} height={161} className="w-full h-auto" />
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
