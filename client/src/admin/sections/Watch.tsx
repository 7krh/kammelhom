import React, { useEffect, useState } from 'react';
import type { LiveGame, WatchedGame } from '@kammelhom/engine';
import { api, type Failure } from '../../online/api';
import type { RoomMeta } from '../../net/useGameSocket';
import { GameTable } from '../../components/table/GameTable';
import { t } from '../../i18n';
import { Button, Failed, KIND_NAMES, Loading, Page, showDone, useStaff } from '../ui';
import { go, href } from '../route';
import { EndGame } from './Games';
import '../english/sections';

const ASK_MS = 1000;
const nothing = () => {};

/** Asks again a second after each answer. Nobody at the table notices. */
function useWatched(id: string) {
  const [seen, setSeen] = useState<WatchedGame | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let timer = 0;
    let isOver = false;
    const ask = async () => {
      if (document.visibilityState === 'visible') {
        const answer = await api<WatchedGame>('GET', `/admin/games/${encodeURIComponent(id)}/watch`);
        if (isOver) return;
        if (answer.ok) setSeen(answer);
        setError(answer.ok ? null : answer);
        if (!answer.ok && (answer.code === 'NOT_FOUND' || answer.code === 'NOT_ALLOWED')) return;
      }
      timer = window.setTimeout(ask, ASK_MS);
    };
    void ask();
    return () => {
      isOver = true;
      window.clearTimeout(timer);
    };
  }, [id, round]);
  return { seen, error, retry: () => setRound((n) => n + 1) };
}

/** A running game on the real table, as a spectator sees it: only the open cards. */
const Watch: React.FC<{ id: string }> = ({ id }) => {
  const { seen, error, retry } = useWatched(id);
  const { can } = useStaff();
  const [ending, setEnding] = useState<LiveGame | null>(null);
  const leave = () => go('games');
  const isGone = error?.code === 'NOT_FOUND' || error?.code === 'NOT_ALLOWED';
  const record = seen?.game.record;

  if (!seen || isGone) {
    return (
      <Page title={seen ? t(KIND_NAMES[seen.game.kind]) : t('الجلسة')} back={href('games')}>
        {!error && <Loading />}
        {error && !isGone && <Failed error={error} onRetry={retry} />}
        {isGone && (
          <div className="adm-card p-5 flex flex-col items-start gap-4 text-base font-semibold">
            {error.code === 'NOT_FOUND' ? t('الجلسة خلصت أو تسكّرت.') : t('ما تقدر تشاهد هذي الجلسة: يا إنك تلعب فيها، أو إنها خاصة.')}
            {error.code === 'NOT_FOUND' && record && can('pastGames') && (
              <Button kind="main" href={href('games', `past-${record}`)}>{t('شف كيف انتهت')}</Button>
            )}
          </div>
        )}
      </Page>
    );
  }
  return (
    <div data-testid="admin-watch" className="adm-watch">
      <GameTable
        match={seen.match}
        meta={seen.meta as RoomMeta}
        connected={!error}
        inDiscord={false}
        onUpdateSettings={nothing}
        onSwitchSeat={nothing}
        onStartGame={nothing}
        onCut={nothing}
        onBid={nothing}
        onDouble={nothing}
        onDeclareProjects={nothing}
        onPlayCard={nothing}
        onClaimSawa={nothing}
        onAcceptSawa={nothing}
        onTakeTrick={nothing}
        onOpenQayd={nothing}
        onCancelQayd={nothing}
        onSubmitQayd={nothing}
        onQuickQayd={nothing}
        onDismissQaydVerdict={nothing}
        onNextRound={nothing}
        onReturnFromAfk={nothing}
        onSendEmote={nothing}
        onSendChat={async (text) => {
          if (!can('endGames')) return showDone(t('ما تقدر تكتب في هذي الجلسة'));
          const answer = await api('POST', `/admin/games/${encodeURIComponent(id)}/say`, { text });
          showDone(answer.ok ? t('انرسلت باسم الإدارة') : t('ما انرسلت، حاول مرة ثانية'));
        }}
        onLeave={leave}
        onNotify={showDone}
      />
      <div className="adm-watch-bar">
        <span className="px-2 text-sm font-bold whitespace-nowrap">{t('تشاهد كإدارة، وما أحد يشوفك')}</span>
        {can('endGames') && seen.game.phase !== 'finished' && <Button onClick={() => setEnding(seen.game)} className="whitespace-nowrap">{t('أنهِ الجلسة')}</Button>}
      </div>
      {ending && <EndGame game={ending} onDone={() => setEnding(null)} onClose={() => setEnding(null)} />}
    </div>
  );
};
export default Watch;
