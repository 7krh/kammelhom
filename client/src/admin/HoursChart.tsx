import React, { useState } from 'react';
import type { DayNumbers } from '@kammelhom/engine';
import { count } from '../online/text';
import { t } from '../i18n';
import { Card, QUIET } from './ui';
import { hourName } from './sections/PlayRules';

/** When people play: the matches of all these days together, by hour. */
export const HoursChart: React.FC<{ days: DayNumbers[] }> = ({ days }) => {
  const hours = Array.from({ length: 24 }, (_, h) => days.reduce((n, d) => n + (d.hours[h] ?? 0), 0));
  const most = Math.max(...hours);
  const [picked, setPicked] = useState<number | null>(null);
  const shown = picked ?? hours.indexOf(most);
  return (
    <Card title={t('ساعات الزحمة')} testId="admin-hours">
      {most === 0 ? (
        <p className={QUIET}>{t('تبدأ تتجمع من اليوم')}</p>
      ) : (
        <>
          <p className="text-base font-bold">
            {hourName(shown)}: {count(hours[shown], 'match')}
            {picked === null && <span className={QUIET}> · {t('أكثر ساعة لعب')}</span>}
          </p>
          <div dir="ltr" className="flex items-end gap-0.5 h-28">
            {hours.map((n, h) => (
              <button
                key={h}
                type="button"
                aria-label={`${hourName(h)}: ${count(n, 'match')}`}
                aria-pressed={h === shown}
                onClick={() => setPicked(h)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setPicked(h)}
                className="flex-1 h-full flex items-end cursor-pointer"
              >
                <span
                  className="w-full rounded-t-[3px]"
                  style={{ height: `${n === 0 ? 2 : Math.max(5, (n / most) * 100)}%`, background: n === 0 ? 'var(--night-400)' : h === shown ? '#f0c662' : '#c98500' }}
                />
              </button>
            ))}
          </div>
          <div dir="ltr" className="flex justify-between text-xs font-semibold text-[#d9c7a4]">
            {[0, 6, 12, 18, 23].map((h) => <bdi key={h}>{hourName(h)}</bdi>)}
          </div>
          <p className={QUIET}>{t('بتوقيت الرياض، آخر {0} يوم', days.length)}</p>
        </>
      )}
    </Card>
  );
};
