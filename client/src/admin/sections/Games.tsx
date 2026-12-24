import React, { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { AdminGames, LiveGame } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { count, span } from '../../online/text';
import { t } from '../../i18n';
import { Button, ConfirmBox, Empty, Failed, Field, KIND_NAMES, Loading, Page, Person, QUIET, showDone, useEvery, useStaff } from '../ui';

const PHASES: Record<LiveGame['phase'], string> = { waiting: 'تنتظر لاعبين', playing: 'يلعبون', finished: 'خلصت' };

const Game: React.FC<{ game: LiveGame; onEnd?: () => void; onSay?: () => void }> = ({ game, onEnd, onSay }) => (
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
    {(onEnd || onSay) && (
      <div className="mt-auto grid grid-flow-col auto-cols-fr gap-2">
        {onSay && <Button onClick={onSay}>{t('اكتب لهم')}</Button>}
        {onEnd && <Button onClick={onEnd}>{t('أنهِ الجلسة')}</Button>}
      </div>
    )}
  </article>
);

const Games: React.FC = () => {
  const { data, error, reload } = useApi<AdminGames>('/admin/games');
  const [ending, setEnding] = useState<LiveGame | null>(null);
  const [writing, setWriting] = useState<LiveGame | null>(null);
  const [text, setText] = useState('');
  const { can } = useStaff();
  useEvery(15_000, reload);
  const done = (text: string) => {
    setEnding(null);
    setWriting(null);
    setText('');
    showDone(text);
    void reload();
  };
  const games = data && [...data.games].sort((a, b) => Number(b.stuck) - Number(a.stuck) || b.startedAt - a.startedAt);
  return (
    <Page title={t('الجلسات')} onRefresh={reload}>
      {error && <Failed error={error} onRetry={() => void reload()} />}
      {!games && !error && <Loading />}
      {data && data.silent > 0 && (
        <p role="status" className="adm-card px-4 py-3 text-sm font-bold text-[#f0c662]">
          {t('سيرفرات ما ردّت: {0}. يمكن فيه جلسات ما تطلع هنا.', data.silent)}
        </p>
      )}
      {games?.length === 0 && <div className="adm-card"><Empty>{t('ما فيه أحد يلعب الحين')}</Empty></div>}
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {games?.map((g) => (
          <Game key={g.id} game={g} onEnd={can('endGames') && g.phase !== 'finished' ? () => setEnding(g) : undefined} onSay={can('endGames') ? () => setWriting(g) : undefined} />
        ))}
      </div>
      {writing && (
        <ConfirmBox
          title={t('رسالة للجلسة')}
          verb={t('أرسلها')}
          disabled={!text.trim()}
          request={() => api('POST', `/admin/games/${encodeURIComponent(writing.id)}/say`, { text: text.trim() })}
          onDone={() => done(t('انرسلت الرسالة'))}
          onClose={() => setWriting(null)}
        >
          <Field label={t('الرسالة')} hint={t('تطلع في دردشة الجلسة باسم الإدارة.')} lines={2} maxLength={200} value={text} onChange={setText} />
        </ConfirmBox>
      )}
      {ending && (
        <ConfirmBox
          title={t('تنهي الجلسة؟')}
          verb={t('أنهِ الجلسة')}
          request={async () => {
            const answer = await api('POST', `/admin/games/${encodeURIComponent(ending.id)}/end`);
            if (!answer.ok && answer.code === 'NOT_FOUND') done(t('ما لقينا الجلسة، يمكن خلصت'));
            return answer;
          }}
          onDone={() => done(t('انتهت الجلسة'))}
          onClose={() => setEnding(null)}
        >
          <p>{t('توقف الصكة على {0} الحين، وما يفوز أحد. ما تقدر ترجعها.', count(ending.people.length, 'player'))}</p>
        </ConfirmBox>
      )}
    </Page>
  );
};
export default Games;
