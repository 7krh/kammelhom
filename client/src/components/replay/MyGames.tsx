import React, { Suspense, useState } from 'react';
import type { MyGame, MyGameDetail, Seat } from '@kammelhom/engine';
import { useApi, usePages } from '../../online/api';
import { dayAndTime, playerName } from '../../online/text';
import { t } from '../../i18n';
import { lazy } from '../../lazy';
import { Empty, Failed, Loading } from '../lobby/OnlineParts';
import { LobbyDialog } from '../lobby/LobbyParts';
import { Replay } from './Replay';

const KINDS: Record<MyGame['kind'], string> = { quick: 'لعب سريع', ranked: 'تنافسي', league: 'دوري', friends: 'مع الأصحاب', bots: 'ضد الكمبيوتر' };
const rowsOf = (page: { games: MyGame[] }) => page.games;
const isMine = (g: MyGame) => (g.winner === 'us' ? 0 : 1) === g.seat % 2;

const ReplayTable = lazy(() => import('./ReplayTable'));

const One: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
  const { data, error, reload } = useApi<MyGameDetail>(`/me/games/${encodeURIComponent(id)}`);
  if (!data) return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />;
  if (!data.replay?.length) return <Empty>{t('هذي الصكة ما انحفظت أوراقها')}</Empty>;
  if (data.film) return <Suspense fallback={<Loading />}><ReplayTable saved={{ ...data, film: data.film }} seat={data.seat} onClose={onClose} /></Suspense>;
  // Whoever left first sat there first
  const names = Object.fromEntries([...data.people].sort((a, b) => Number(!a.left) - Number(!b.left)).map((p) => [p.seat, playerName(p.name)]));
  return <Replay rounds={data.replay} names={names as Partial<Record<Seat, string>>} below={data.seat} />;
};

const List: React.FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
  const list = usePages<{ games: MyGame[]; next?: string }, MyGame>('/me/games', rowsOf);
  if (!list.rows) return list.error ? <Failed error={list.error} onRetry={() => void list.load()} /> : <Loading />;
  if (list.rows.length === 0) return <Empty>{t('ما فيه صكات محفوظة. صكاتك مع الناس تطلع هنا أول ما تخلص.')}</Empty>;
  return (
    <div className="flex flex-col gap-1.5">
      {list.rows.map((g) => (
        <button key={g.id} type="button" data-testid="my-game" onClick={() => onOpen(g.id)} className="online-row rounded-xl px-3.5 py-2.5 flex items-center gap-3 text-start cursor-pointer">
          <span className="flex-1 min-w-0 leading-snug">
            <span className="block text-base font-bold">
              {t(KINDS[g.kind])} · {g.winner === null ? t('ما كملت') : isMine(g) ? t('فوز') : t('خسارة')}
            </span>
            <bdi className="block text-sm font-semibold text-[#d9c7a4] truncate">
              {g.people.filter((p) => p.seat !== g.seat).map((p) => playerName(p.name)).join(' · ')}
            </bdi>
            <span className="block text-xs font-semibold text-[#d9c7a4]">{dayAndTime(g.endedAt)}</span>
          </span>
          <bdi dir="ltr" className="rp-score" data-end={g.winner === null ? undefined : isMine(g) ? 'won' : 'lost'}>{(g.seat % 2 === 0 ? g.score : [...g.score].reverse()).join(' : ')}</bdi>
        </button>
      ))}
      {list.next && (
        <button type="button" disabled={list.loading} onClick={() => void list.load(list.next!)} className="btn-night h-11 rounded-xl text-sm font-bold cursor-pointer">
          {t('عرض المزيد')}
        </button>
      )}
    </div>
  );
};

/** The player's own finished games, to look at again with open cards. */
const MyGames: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <LobbyDialog title={t('صكاتي')} testId="my-games" maxWidth="max-w-xl" onClose={onClose}>
      {open === null ? (
        <List onOpen={setOpen} />
      ) : (
        <div className="flex flex-col gap-3">
          <button type="button" data-testid="my-games-back" onClick={() => setOpen(null)} className="lobby-quiet self-start h-11 px-3 rounded-xl text-sm font-bold cursor-pointer">
            {t('كل صكاتي')}
          </button>
          <One id={open} onClose={() => setOpen(null)} />
        </div>
      )}
    </LobbyDialog>
  );
};
export default MyGames;
