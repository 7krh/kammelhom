import React, { useEffect, useState } from 'react';
import type { FinishedGame, FinishedGames, MatchKind } from '@kammelhom/engine';
import { usePages } from '../../online/api';
import { dayAndTime, playerName } from '../../online/text';
import { t } from '../../i18n';
import { Button, Empty, Failed, KIND_NAMES, Loading, More, Page, Problem, QUIET, Row } from '../ui';
import { href } from '../route';
import { pastList } from '../gameList';
import { GameTabs, KindSelect } from './Games';
import { PlayerPicker } from './PlayerPicker';
import '../english/sections';

const gamesOf = (page: FinishedGames) => page.games;

/** The names of one side, computers included. */
export function sideNames({ people }: Pick<FinishedGame, 'people'>, side: 0 | 1): string {
  return [side, side + 2]
    .map((seat) => people.find((p) => p.seat === seat && !p.left) ?? people.find((p) => p.seat === seat))
    .map((p) => (p ? `\u2068${playerName(p.name)}\u2069` : t('كمبيوتر')))
    .join(' · ');
}

const PastGames: React.FC = () => {
  const [asked, setAsked] = useState({ ...pastList });
  useEffect(() => void Object.assign(pastList, asked), [asked]);
  const change = (part: Partial<typeof pastList>) => setAsked((a) => ({ ...a, ...part }));
  const { player, day, kind } = asked;
  const isFiltered = Boolean(player || day || kind);
  const query = new URLSearchParams({
    ...(player && { player: player.id }),
    ...(player && asked.with && { with: asked.with.id }),
    ...(day && { day }),
    ...(kind && { kind }),
  });
  const { rows, next, error, loading, load } = usePages<FinishedGames, FinishedGame>(`/admin/past-games?${query}`, gamesOf);
  return (
    <Page title={t('الجلسات')} onRefresh={() => load()}>
      <GameTabs now="past" />
      <div className="adm-card p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="grid sm:grid-cols-2 gap-3 items-start">
          <PlayerPicker label={t('لاعب')} value={player} onChange={(p) => change({ player: p, with: null })} testId="admin-past-player" />
          {player && <PlayerPicker label={t('لعب مع')} value={asked.with} onChange={(p) => change({ with: p })} />}
        </div>
        <div className="grid grid-cols-2 gap-3 items-end">
          <KindSelect value={kind} kinds={['quick', 'ranked', 'league', 'friends']} onChange={(k: MatchKind | '') => change({ kind: k })} />
          <label className="flex flex-col gap-1.5 min-w-0 text-sm font-bold text-[#d9c7a4]">
            {t('يوم معيّن')}
            <input
              type="date"
              value={day}
              onChange={(e) => change({ day: e.target.value })}
              className="lobby-field h-12 min-w-0 rounded-xl px-3 text-base font-semibold"
            />
          </label>
        </div>
        {isFiltered && (
          <Button onClick={() => setAsked({ player: null, with: null, day: '', kind: '' })} className="self-start">{t('شيل الفلاتر')}</Button>
        )}
      </div>
      {error && !rows && <Failed error={error} onRetry={() => void load()} />}
      {!rows && !error && <Loading />}
      {rows && (
        <div className="adm-card p-2.5 flex flex-col gap-2" aria-busy={loading}>
          {rows.length === 0 && <Empty>{next ? t('ما طلع شيء للحين، شف المزيد') : t('ما لقينا صكات')}</Empty>}
          {rows.map((g) => (
            <Row key={g.id} testId="admin-past-game" href={href('games', `past-${g.id}`)}>
              <span className="flex-1 min-w-0 leading-snug">
                <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-base font-bold">
                  <span className={`truncate ${g.winner === 'us' ? 'text-[#f0c662]' : ''}`}>{sideNames(g, 0)}</span>
                  <span className="tabular-nums whitespace-nowrap">{g.score[0]} : {g.score[1]}</span>
                  <span className={`truncate text-end ${g.winner === 'them' ? 'text-[#f0c662]' : ''}`}>{sideNames(g, 1)}</span>
                </span>
                <span className={`${QUIET} block`}>
                  {t(KIND_NAMES[g.kind])} · {dayAndTime(g.startedAt)}
                  {!g.winner && ` · ${t('ما فاز أحد')}`}
                </span>
              </span>
            </Row>
          ))}
          <Problem error={error} />
          <More next={next} loading={loading} load={load} />
        </div>
      )}
      <p className="text-sm font-semibold text-[var(--night-700)]">
        {t('تنحفظ صكات الناس مع بعض 90 يوم، من بعد ما نزلت هذي الميزة. اللعب ضد الكمبيوتر ما ينحفظ.')}
      </p>
    </Page>
  );
};
export default PastGames;
