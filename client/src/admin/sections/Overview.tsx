import React, { useState } from 'react';
import type { AdminOverview, DayNumbers, MatchKind } from '@kammelhom/engine';
import { useApi } from '../../online/api';
import { t } from '../../i18n';
import { Card, Empty, Failed, KIND_NAMES, Loading, Page, Tile, useEvery, useStaff } from '../ui';
import { DayChart, dayName, type Series } from '../charts';
import { useLive } from '../live';
import { HoursChart } from '../HoursChart';
import { playerList } from '../playerList';
import { href } from '../route';

/** Each kind keeps its colour everywhere. */
const KINDS: [MatchKind, string][] = [
  ['quick', '#c98500'],
  ['friends', '#3987e5'],
  ['ranked', '#199e70'],
  ['league', '#9085e9'],
  ['bots', '#a39379'],
];
const matches = (d: DayNumbers) => Object.values(d.started).reduce((a, b) => a + b, 0);

const Today: React.FC<{ days: DayNumbers[] }> = ({ days }) => {
  const today = days[days.length - 1];
  const before = days[days.length - 8] as DayNumbers | undefined;
  const tiles: [string, (d: DayNumbers) => number][] = [
    ['زوار', (d) => d.visitors],
    ['لعبوا', (d) => d.players],
    ['صكات', matches],
    ['جدد', (d) => d.newPlayers],
  ];
  return (
    <section aria-label={t('اليوم')} className="flex flex-col gap-2">
      <h2 className="text-base font-bold text-[var(--night-700)]">{t('اليوم للحين')}</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {tiles.map(([name, of]) => (
          <Tile key={name} label={t(name)} value={of(today)} note={before && t('قبل أسبوع، اليوم كله: {0}', of(before))} />
        ))}
      </div>
    </section>
  );
};

const Habits: React.FC<{ days: DayNumbers[] }> = ({ days }) => {
  const week = days.slice(-7);
  const wait = (mode: 'ranked' | 'quick') => {
    const all = week.map((d) => d.waits[mode] ?? [0, 0]);
    const people = all.reduce((n, [, p]) => n + p, 0);
    return people > 0 ? t('{0}ث', Math.round(all.reduce((n, [s]) => n + s, 0) / people)) : '-';
  };
  // Not today, and no days from before this was counted
  const known = days.slice(0, -1).filter((d) => Object.keys(d.hours).length > 0);
  const [fresh, back] = [known.reduce((n, d) => n + d.newPlayers, 0), known.reduce((n, d) => n + d.returned, 0)];
  return (
    <div className="grid lg:grid-cols-2 gap-3 lg:gap-4 items-start">
      <HoursChart days={days} />
      <div className="grid grid-cols-2 gap-2.5">
        <Tile label={t('انتظار التنافسي')} value={wait('ranked')} note={t('المتوسط، آخر 7 أيام')} />
        <Tile label={t('انتظار اللعب السريع')} value={wait('quick')} note={t('المتوسط، آخر 7 أيام')} />
        <Tile label={t('جدد ورجعوا')} value={fresh > 0 ? `${Math.round((100 * back) / fresh)}%` : '-'} note={t('{0} من {1}، رجعوا في يوم ثاني خلال أسبوع', back, fresh)} />
        <Tile label={t('زوار مو جدد اليوم')} value={Math.max(0, days[days.length - 1].visitors - days[days.length - 1].newPlayers)} note={t('لعبوا أو دخلوا قبل')} />
      </div>
    </div>
  );
};

const Charts: React.FC<{ days: DayNumbers[] }> = ({ days }) => {
  const [picked, setPicked] = useState<number | null>(null);
  const shared = { days, picked: Math.min(picked ?? days.length - 1, days.length - 1), onPick: setPicked };
  const people: Series[] = [
    { name: t('زوار'), color: '#c98500', of: (d) => d.visitors },
    { name: t('لعبوا'), color: '#3987e5', of: (d) => d.players },
  ];
  const kinds: Series[] = KINDS.map(([kind, color]) => ({ name: t(KIND_NAMES[kind]), color, of: (d) => d.started[kind] ?? 0 }));
  return (
    <div className="grid lg:grid-cols-2 gap-3 lg:gap-4">
      <DayChart {...shared} title={t('الناس')} kind="lines" series={people} />
      <DayChart {...shared} title={t('الصكات')} kind="bars" series={kinds} />
      <DayChart {...shared} title={t('لاعبين جدد')} kind="bars" series={[{ name: t('جدد'), color: '#d8c6a2', of: (d) => d.newPlayers }]} />
      <Card title={t('كل الأيام')}>
        <div tabIndex={0} role="group" aria-label={t('كل الأيام')} className="lobby-scroll max-h-64">
          <table className="adm-table">
            <thead>
              <tr className="text-[#d9c7a4]">
                {['التاريخ', 'زوار', 'جدد', 'لعبوا', 'صكات', 'اكتملت'].map((name) => (
                  <th key={name} scope="col">{t(name)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <th scope="row">{dayName(d)}</th>
                  <td>{d.visitors}</td>
                  <td>{d.newPlayers}</td>
                  <td>{d.players}</td>
                  <td>{matches(d)}</td>
                  <td>{d.finished}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

const Overview: React.FC = () => {
  const { data, error, reload } = useApi<AdminOverview>('/admin/overview?days=30');
  const { can } = useStaff();
  const { counts, overview } = useLive();
  useEvery(30_000, reload);
  return (
    <Page title={t('نظرة عامة')} onRefresh={reload}>
      {error && data && <Failed error={error} onRetry={() => void reload()} />}
      {!data ? (
        error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />
      ) : (
        <>
          <div className={`grid gap-2.5 ${data.tickets === undefined ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
            <Tile
              label={t('متصلين الحين')}
              value={(counts ?? overview ?? data).people}
              href={can('players') ? href('players') : undefined}
              onOpen={() => void Object.assign(playerList, { show: 'online', name: '' })}
            />
            <Tile label={t('جلسات شغالة')} value={(counts ?? overview ?? data).tables} href={can('games') ? href('games') : undefined} />
            <Tile label={t('بلاغات جديدة')} value={`${data.reports}${data.moreReports ? '+' : ''}`} href={can('reports') ? href('reports') : undefined} />
            {data.tickets !== undefined && <Tile label={t('ينتظرون رد الدعم')} value={data.tickets} href={href('support')} />}
          </div>
          {data.days.length === 0 ? (
            <div className="adm-card"><Empty>{t('ما فيه أرقام للحين')}</Empty></div>
          ) : (
            <>
              <Today days={data.days} />
              <Habits days={data.days} />
              <Charts days={data.days} />
            </>
          )}
        </>
      )}
    </Page>
  );
};
export default Overview;
