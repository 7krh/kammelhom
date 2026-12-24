import React, { useState } from 'react';
import type { AdminAction, AdminPlayer, AdminPlayerMore, League } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { count, playerName, rankName } from '../../online/text';
import { t } from '../../i18n';
import { Button, Card, ConfirmBox, Failed, Field, Loading, Person, QUIET, showDone, useStaff } from '../ui';
import { nameIn } from './History';
import { Facts } from './Report';
import '../english/sections';

const STATUS: Record<League['status'], string> = { upcoming: 'ما بدا', active: 'شغال', ended: 'خلص' };

/** Sets the points or starts the season again. The player reads why. */
const FixRank: React.FC<{ player: AdminPlayer; rank: NonNullable<AdminPlayerMore['rank']>; onDone: () => void }> = ({ player, rank, onDone }) => {
  const [asking, setAsking] = useState<'points' | 'resetRank' | null>(null);
  const [points, setPoints] = useState(String(rank.points));
  const [why, setWhy] = useState('');
  const next = Number(points);
  const isGood = points.trim() !== '' && Number.isInteger(next) && next >= 0 && next <= 10_000 && next !== rank.points;
  const send = (what: AdminAction) => () => api('POST', `/admin/players/${encodeURIComponent(player.id)}`, what);
  const text = why.trim();
  const box = {
    disabled: !text || (asking === 'points' && !isGood),
    onClose: () => setAsking(null),
    onDone: () => {
      setAsking(null);
      showDone(t('تغيّرت رتبة {0}', nameIn(player.name)));
      onDone();
    },
  };
  const reason = <Field label={t('السبب')} hint={t('يشوفه اللاعب.')} maxLength={300} value={why} onChange={setWhy} />;
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={rank.placementsLeft > 0} data-testid="admin-fix-points" onClick={() => setAsking('points')}>{t('عدّل نقاطه')}</Button>
        <Button data-testid="admin-reset-rank" onClick={() => setAsking('resetRank')}>{t('صفّر رتبته')}</Button>
      </div>
      {asking === 'points' && (
        <ConfirmBox title={t('تعديل نقاط {0}', nameIn(player.name))} verb={t('عدّلها')} request={send({ action: 'points', points: next, text })} {...box}>
          <Field label={t('النقاط الجديدة')} inputMode="numeric" maxLength={5} dir="ltr" value={points} onChange={setPoints} />
          {isGood && <p>{rankName(rank.points)} ({rank.points}) ← {rankName(next)} ({next})</p>}
          {reason}
        </ConfirmBox>
      )}
      {asking === 'resetRank' && (
        <ConfirmBox title={t('تصفير رتبة {0}؟', nameIn(player.name))} verb={t('صفّرها')} request={send({ action: 'resetRank', text })} {...box}>
          <p>{t('يبدأ الموسم من جديد بدون نقاط ولا رتبة. ما ينفع ترجّعها.')}</p>
          {reason}
        </ConfirmBox>
      )}
    </>
  );
};

/** Rank, seasons with friends, and who they play with. */
export const PlayerMore: React.FC<{ player: AdminPlayer; mayAct: boolean; onChanged: () => void }> = ({ player, mayAct, onChanged }) => {
  const { can } = useStaff();
  const { data, error, reload } = useApi<AdminPlayerMore>(`/admin/players/${encodeURIComponent(player.id)}/more`);
  if (!data) return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading rows={2} />;
  const { rank, leagues, friends } = data;
  return (
    <>
      <Card title={t('رتبته في التنافسي')} testId="admin-rank">
        {rank ? (
          <>
            <Facts
              facts={[
                [t('الرتبة'), rank.placementsLeft > 0 ? t('باقي له {0}', count(rank.placementsLeft, 'match')) : rankName(rank.points)],
                [t('النقاط'), rank.placementsLeft > 0 ? undefined : rank.points],
                [t('لعب'), count(rank.games, 'match')],
                [t('فاز'), count(rank.wins, 'match')],
                [t('الموسم'), <bdi key="season">{rank.season}</bdi>],
              ]}
            />
            {mayAct && can('ranks') && (
              <FixRank
                key={rank.points}
                player={player}
                rank={rank}
                onDone={() => {
                  void reload();
                  onChanged();
                }}
              />
            )}
          </>
        ) : (
          <p className={QUIET}>{t('ما لعب تنافسي هذا الموسم')}</p>
        )}
      </Card>
      <Card title={t('أكثر ناس يلعب معهم')} testId="admin-friends">
        {friends.length === 0 && <p className={QUIET}>{t('ما فيه صكات محفوظة له')}</p>}
        <ul className="flex flex-col gap-2">
          {friends.map(({ person, together, against }) => (
            <li key={person.id} className="online-row rounded-xl px-3.5 py-2.5">
              <Person person={person} small>
                <span className={QUIET}>{t('معه {0} · ضده {1}', together, against)}</span>
              </Person>
            </li>
          ))}
        </ul>
      </Card>
      {leagues.length > 0 && (
        <Card title={t('مواسمه مع أصحابه')} testId="admin-leagues">
          <ul className="flex flex-col gap-2">
            {leagues.map((l, i) => (
              <li key={i} className="online-row rounded-xl px-3.5 py-2.5 leading-snug">
                <bdi className="block text-base font-bold truncate">{playerName(l.name)}</bdi>
                <span className={QUIET}>
                  {t(STATUS[l.status])} · {count(l.members, 'player')}{l.mine && ` · ${t('هو اللي سواه')}`}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
};
