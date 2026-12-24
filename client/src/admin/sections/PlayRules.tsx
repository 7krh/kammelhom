import React, { useState } from 'react';
import { FILL_SECONDS, TURN_SECONDS, type PlaySettings } from '@kammelhom/engine';
import { t } from '../../i18n';
import { Button, Card, Choices, ConfirmBox, LABEL, QUIET, showDone, useStaff } from '../ui';
import { putSite, type PartProps } from '../siteState';
import '../english/sections';

/** 20 is "8 PM". */
export const hourName = (hour: number) => {
  const h = hour % 24;
  return `${h % 12 || 12} ${h < 12 ? t('ص') : t('م')}`;
};
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const secondsOf = (options: readonly number[]) => options.map((s) => [s, t('{0}ث', s)] as const);

/** How ranked and quick play work. Only the owner changes it. */
export const PlayRules: React.FC<PartProps> = ({ site, onSaved }) => {
  const mayChange = useStaff().can('settings');
  const [play, setPlay] = useState<PlaySettings>(site.play);
  const [asking, setAsking] = useState(false);
  const { rankedHours: hours } = play;
  const change = (part: Partial<PlaySettings>) => setPlay((p) => ({ ...p, ...part }));
  const pickHour = (which: 'from' | 'to') => (
    <label className="flex flex-col gap-1.5 min-w-0">
      <span className={LABEL}>{which === 'from' ? t('يفتح') : t('يسكّر')}</span>
      <select
        disabled={!mayChange}
        value={hours![which] % 24}
        onChange={(e) => change({ rankedHours: { ...hours!, [which]: Number(e.target.value) } })}
        className="lobby-field h-12 rounded-xl px-3.5 text-base font-bold cursor-pointer"
      >
        {HOURS.map((h) => <option key={h} value={h}>{hourName(h)}</option>)}
      </select>
    </label>
  );
  return (
    <Card title={t('طريقة اللعب')} testId="admin-play">
      <Choices
        label={t('متى يفتح التنافسي؟')}
        disabled={!mayChange}
        options={[['always', t('دايم')], ['hours', t('ساعات معيّنة')]] as const}
        value={hours ? 'hours' : 'always'}
        onChange={(v) => change({ rankedHours: v === 'hours' ? (site.play.rankedHours ?? { from: 20, to: 0 }) : null })}
      />
      {hours && <div className="grid grid-cols-2 gap-2.5">{pickHour('from')}{pickHour('to')}</div>}
      {hours && <p className={QUIET}>{t('بتوقيت الرياض، كل يوم.')}</p>}
      <Choices label={t('وقت الدور في السريع والتنافسي')} disabled={!mayChange} options={secondsOf(TURN_SECONDS)} value={play.turnSec} onChange={(s) => change({ turnSec: s as PlaySettings['turnSec'] })} />
      <Choices label={t('أطول انتظار قبل يجي الكمبيوتر')} disabled={!mayChange} options={secondsOf(FILL_SECONDS)} value={play.fillSec} onChange={(s) => change({ fillSec: s as PlaySettings['fillSec'] })} />
      {mayChange ? (
        <Button
          kind="main"
          className="self-start"
          data-testid="admin-play-save"
          disabled={JSON.stringify(play) === JSON.stringify(site.play) || (hours !== null && hours.from === hours.to % 24)}
          onClick={() => setAsking(true)}
        >
          {t('احفظ')}
        </Button>
      ) : (
        <p className={QUIET}>{t('المالك بس يغيّرها.')}</p>
      )}
      {asking && (
        <ConfirmBox
          title={t('تغيّر طريقة اللعب؟')}
          verb={t('غيّرها')}
          request={() => putSite(() => ({ play }))}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            showDone(t('تغيّرت طريقة اللعب'));
            onSaved();
          }}
        >
          <p>{t('تمشي على الصكات الجديدة. اللي يلعبون الحين ما يتغيّر عليهم شيء.')}</p>
        </ConfirmBox>
      )}
    </Card>
  );
};
