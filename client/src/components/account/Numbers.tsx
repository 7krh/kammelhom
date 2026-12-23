import React from 'react';
import type { DayNumbers, MatchKind } from '@kammelhom/engine';
import { useApi } from '../../online/api';
import { t } from '../../i18n';
import { Failed, LABEL, Loading } from '../lobby/OnlineParts';

const KINDS: [MatchKind, string][] = [
  ['quick', 'لعب سريع'],
  ['ranked', 'تنافسي'],
  ['league', 'الدوريات'],
  ['friends', 'مع أصحاب'],
  ['bots', 'ضد الكمبيوتر'],
];

const total = (started: DayNumbers['started']) => Object.values(started).reduce((sum, n) => sum + n, 0);

/** How many people came and played, for whoever runs the game. */
export const Numbers: React.FC = () => {
  const { data, error, reload } = useApi<{ days: DayNumbers[] }>('/me/numbers');
  if (error && !data) return <Failed error={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;
  const kinds = KINDS.map(([kind, name]) => [name, data.days.reduce((sum, d) => sum + (d.started[kind] ?? 0), 0)] as const);

  return (
    <section data-testid="numbers">
      <h3 className={`${LABEL} mb-2`}>{t('أرقام اللعبة')}</h3>
      {data.days.length === 0 ? (
        <p className="font-semibold">{t('ما فيه أرقام للحين')}</p>
      ) : (
        <>
          <table className="w-full text-center text-sm font-bold">
            <thead className="text-xs text-[#d9c7a4]">
              <tr>
                {['اليوم', 'دخلوا', 'جدد', 'لعبوا', 'بدأت', 'كملت'].map((name) => (
                  <th key={name} scope="col" className="pb-1 first:text-start">{t(name)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.days.map((d) => (
                <tr key={d.day} className="border-t border-[var(--night-400)]">
                  <th scope="row" className="h-9 text-start"><bdi dir="ltr">{d.day.slice(5)}</bdi></th>
                  {[d.visitors, d.newPlayers, d.players, total(d.started), d.finished].map((n, i) => (
                    <td key={i}>{n}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-sm font-semibold text-[#d9c7a4]">
            {kinds.filter(([, n]) => n > 0).map(([name, n]) => `${t(name)} ${n}`).join(' · ')}
          </p>
        </>
      )}
    </section>
  );
};
