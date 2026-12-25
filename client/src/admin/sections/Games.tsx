import React, { useEffect, useState } from 'react';
import { Eye, TriangleAlert } from 'lucide-react';
import type { AdminGames, LiveGame, MatchKind } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { count, span } from '../../online/text';
import { t } from '../../i18n';
import { Button, ConfirmBox, Empty, Failed, Field, KIND_NAMES, Loading, Page, Person, QUIET, showDone, useEvery, useStaff } from '../ui';
import { ASK_MS, NeedsServer, useLive } from '../live';
import { href } from '../route';
import { findLive, liveList } from '../gameList';

const PHASES: Record<LiveGame['phase'], string> = { waiting: 'تنتظر لاعبين', playing: 'يلعبون', finished: 'خلصت' };

const Game: React.FC<{ game: LiveGame; onEnd?: () => void; onSay?: () => void; watch?: string; offline: boolean }> = ({
  game, onEnd, onSay, watch, offline,
}) => (
  <article data-testid="admin-game" className="adm-card p-3.5 flex flex-col gap-3">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 leading-snug">
        <h2 className="text-base font-bold">
          {t(KIND_NAMES[game.kind])}
          {game.private && <span className={QUIET}> · {t('خاصة')}</span>}
        </h2>
        <div className={QUIET}>
          {t(PHASES[game.phase])} · {t('بدت قبل {0}', span(Date.now() - game.startedAt))}
        </div>
      </div>
      {game.stuck ? (
        <span className="adm-mark" data-warn>{t('واقفة')}</span>
      ) : (
        game.phase !== 'waiting' && (
          <div className="text-center leading-tight">
            <div dir="ltr" className="text-lg font-bold tabular-nums">{game.score.join(' : ')}</div>
            <div className={QUIET}>{t('النتيجة')}</div>
          </div>
        )
      )}
    </div>
    {game.stuck && (
      <p className="flex items-center gap-2 text-sm font-bold text-[#f0c662]">
        <TriangleAlert className="w-4 h-4 shrink-0" />
        {t('آخر حركة قبل {0}', span(Date.now() - game.lastMoveAt))} · <bdi dir="ltr">{game.score.join(' : ')}</bdi>
      </p>
    )}
    <ul className="grid grid-cols-2 gap-x-3 gap-y-2">
      {game.people.map((p) => (
        <li key={p.id} className="min-w-0"><Person person={p} small /></li>
      ))}
      {game.computers > 0 && <li className={`${QUIET} flex items-center`}>{t('كمبيوتر: {0}', game.computers)}</li>}
    </ul>
    {(onEnd || onSay || watch) && (
      <div className="mt-auto grid grid-flow-col auto-cols-fr gap-2">
        {watch && <Button kind="main" href={watch} icon={<Eye className="w-4 h-4" />} className="!px-2">{t('شاهد')}</Button>}
        {onSay && <Button disabled={offline} onClick={onSay}>{t('اكتب لهم')}</Button>}
        {onEnd && <Button disabled={offline} onClick={onEnd}>{t('أنهِ الجلسة')}</Button>}
      </div>
    )}
  </article>
);

/** The running games and the finished ones, for those who may see both. */
export const GameTabs: React.FC<{ now: 'live' | 'past' }> = ({ now }) => {
  const { can } = useStaff();
  if (!can('pastGames')) return null;
  return (
    <div role="group" aria-label={t('أي جلسات؟')} className="grid grid-cols-2 gap-2">
      {([['live', 'شغالة الحين', href('games')], ['past', 'خلصت', href('games', 'past')]] as const).map(([id, name, to]) => (
        <a
          key={id}
          href={to}
          aria-current={now === id ? 'page' : undefined}
          className={`${now === id ? 'btn-sand' : 'btn-night'} min-h-11 rounded-xl text-sm font-bold flex items-center justify-center`}
        >
          {t(name)}
        </a>
      ))}
    </div>
  );
};

export const KindSelect: React.FC<{ value: MatchKind | ''; kinds: MatchKind[]; onChange: (kind: MatchKind | '') => void }> = ({ value, kinds, onChange }) => (
  <label className="flex flex-col gap-1.5 min-w-0 text-sm font-bold text-[#d9c7a4]">
    {t('النوع')}
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as MatchKind | '')}
      className="lobby-field h-12 min-w-0 rounded-xl px-3.5 text-base font-semibold cursor-pointer"
    >
      <option value="">{t('الكل')}</option>
      {kinds.map((k) => <option key={k} value={k}>{t(KIND_NAMES[k])}</option>)}
    </select>
  </label>
);

export const EndGame: React.FC<{ game: LiveGame; onDone: () => void; onClose: () => void }> = ({ game, onDone, onClose }) => {
  const { offline } = useLive();
  const finish = (text: string) => {
    showDone(text);
    onDone();
  };
  return (
    <ConfirmBox
      title={t('تنهي الجلسة؟')}
      verb={t('أنهِ الجلسة')}
      disabled={offline}
      request={async () => {
        const answer = await api('POST', `/admin/games/${encodeURIComponent(game.id)}/end`);
        if (!answer.ok && answer.code === 'NOT_FOUND') finish(t('ما لقينا الجلسة، يمكن خلصت'));
        return answer;
      }}
      onDone={() => finish(t('انتهت الجلسة'))}
      onClose={onClose}
    >
      <p>{t('توقف الصكة على {0} الحين، وما يفوز أحد. ما تقدر ترجعها.', count(game.people.length, 'player'))}</p>
      <NeedsServer />
    </ConfirmBox>
  );
};

const Games: React.FC = () => {
  const { data: loaded, error, reload } = useApi<AdminGames>('/admin/games');
  const { live, offline, games: fromLine } = useLive();
  const data = fromLine ?? loaded;
  const [ending, setEnding] = useState<LiveGame | null>(null);
  const [writing, setWriting] = useState<LiveGame | null>(null);
  const [text, setText] = useState('');
  const { can } = useStaff();
  useEvery(ASK_MS, () => !live && reload());
  const [asked, setAsked] = useState({ ...liveList });
  useEffect(() => void Object.assign(liveList, asked), [asked]);
  const done = (text?: string) => {
    setEnding(null);
    setWriting(null);
    setText('');
    if (text) showDone(text);
    void reload();
  };
  const games = data && findLive(data.games, asked);
  return (
    <Page title={t('الجلسات')} onRefresh={reload}>
      <GameTabs now="live" />
      <div className="adm-card p-3.5 sm:p-4 grid grid-cols-2 sm:grid-cols-[1fr_auto_auto] gap-3 items-end">
        <Field
          label={t('اسم لاعب أو كود الجلسة')}
          className="col-span-2 sm:col-span-1"
          type="search"
          autoComplete="off"
          maxLength={40}
          data-testid="admin-game-search"
          value={asked.text}
          onChange={(text) => setAsked((a) => ({ ...a, text }))}
        />
        <KindSelect value={asked.kind} kinds={['quick', 'ranked', 'league', 'friends', 'bots']} onChange={(kind) => setAsked((a) => ({ ...a, kind }))} />
        <button
          type="button"
          aria-pressed={asked.stuck}
          onClick={() => setAsked((a) => ({ ...a, stuck: !a.stuck }))}
          className={`${asked.stuck ? 'btn-sand' : 'btn-night'} h-12 px-4 rounded-xl text-sm font-bold cursor-pointer`}
        >
          {t('الواقفة بس')}
        </button>
      </div>
      {error && !offline && !live && <Failed error={error} onRetry={() => void reload()} />}
      {!games && !error && <Loading />}
      {can('endGames') && <NeedsServer />}
      {data && data.silent > 0 && (
        <p role="status" className="adm-card px-4 py-3 text-sm font-bold text-[#f0c662]">
          {t('سيرفرات ما ردّت: {0}. يمكن فيه جلسات ما تطلع هنا.', data.silent)}
        </p>
      )}
      {games?.length === 0 && <div className="adm-card"><Empty>{data!.games.length === 0 ? t('ما فيه أحد يلعب الحين') : t('ما لقينا جلسة بهذا البحث')}</Empty></div>}
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {games?.map((g, i) => (
          <Game
            key={g.id || i}
            game={g}
            offline={offline}
            watch={g.id && can('watch') ? href('games', g.id) : undefined}
            onEnd={can('endGames') && g.phase !== 'finished' ? () => setEnding(g) : undefined}
            onSay={can('endGames') ? () => setWriting(g) : undefined}
          />
        ))}
      </div>
      {writing && (
        <ConfirmBox
          title={t('رسالة للجلسة')}
          verb={t('أرسلها')}
          disabled={offline || !text.trim()}
          request={() => api('POST', `/admin/games/${encodeURIComponent(writing.id)}/say`, { text: text.trim() })}
          onDone={() => done(t('انرسلت الرسالة'))}
          onClose={() => setWriting(null)}
        >
          <Field label={t('الرسالة')} hint={t('تطلع في دردشة الجلسة باسم الإدارة.')} lines={2} maxLength={200} value={text} onChange={setText} />
          <NeedsServer />
        </ConfirmBox>
      )}
      {ending && <EndGame game={ending} onDone={() => done()} onClose={() => setEnding(null)} />}
    </Page>
  );
};
export default Games;
