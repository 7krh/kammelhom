import React, { useEffect, useRef, useState } from 'react';
import type { LiveGame, WatchedGame } from '@kammelhom/engine';
import { api, type Failure } from '../../online/api';
import type { RoomMeta } from '../../net/useGameSocket';
import { GameTable } from '../../components/table/GameTable';
import { t } from '../../i18n';
import { Button, Failed, KIND_NAMES, Loading, Page, showDone, useStaff } from '../ui';
import { ASK_MS, useLive } from '../live';
import { openStaffLine } from '../staffLine';
import { go, href } from '../route';
import { EndGame } from './Games';
import '../english/sections';

/** The line gets this long to open before the API is asked. */
const LINE_MS = 3000;
const nothing = () => {};

/** Every move as it happens. While the line is down it asks the API now and then. Nobody at the table notices. */
function useWatched(id: string) {
  const [seen, setSeen] = useState<WatchedGame | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [live, setLive] = useState(false);
  const [round, setRound] = useState(0);
  const isGone = error?.code === 'NOT_FOUND' || error?.code === 'NOT_ALLOWED';
  const liveNow = useRef(false);

  useEffect(() => {
    const close = openStaffLine({
      roomId: id,
      on: {
        'staff:watched': (game: WatchedGame) => {
          setSeen(game);
          setError(null);
        },
      },
      onLive: (now) => setLive((liveNow.current = now)),
      onOver: (code) => code !== 'LIMIT' && setError({ ok: false, code }),
    });
    return () => {
      close();
      setLive((liveNow.current = false));
    };
  }, [id, round]);

  useEffect(() => {
    if (live || isGone) return;
    let isOver = false;
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      const answer = await api<WatchedGame>('GET', `/admin/games/${encodeURIComponent(id)}/watch`);
      if (isOver || liveNow.current) return; // the line has something newer
      if (answer.ok) setSeen(answer);
      setError(answer.ok ? null : answer);
    };
    const first = window.setTimeout(ask, LINE_MS);
    const again = window.setInterval(ask, ASK_MS);
    return () => {
      isOver = true;
      window.clearTimeout(first);
      window.clearInterval(again);
    };
  }, [id, round, live, isGone]);

  const retry = () => {
    setError(null);
    setRound((n) => n + 1);
  };
  return { seen, error, retry };
}

/** A running game on the real table, as a spectator sees it: only the open cards. */
const Watch: React.FC<{ id: string }> = ({ id }) => {
  const { seen, error, retry } = useWatched(id);
  const { can } = useStaff();
  const { offline } = useLive();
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
            {error.code === 'NOT_FOUND' ? t('الجلسة خلصت أو تسكّرت.') : t('هذي جلسة خاصة، يشوفها المالك والمدير بس.')}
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
          if (offline) return showDone(t('يحتاج سيرفر اللعب، وهو متوقف الحين.'));
          const answer = await api('POST', `/admin/games/${encodeURIComponent(id)}/say`, { text });
          showDone(answer.ok ? t('انرسلت باسم الإدارة') : t('ما انرسلت، حاول مرة ثانية'));
        }}
        onLeave={leave}
        onNotify={showDone}
      />
      <div className="adm-watch-bar">
        <span className="px-2 text-sm font-bold whitespace-nowrap">{offline ? t('سيرفر اللعب متوقف') : t('تشاهد كإدارة، وما أحد يشوفك')}</span>
        {can('endGames') && seen.game.phase !== 'finished' && <Button disabled={offline} onClick={() => setEnding(seen.game)} className="whitespace-nowrap">{t('أنهِ الجلسة')}</Button>}
      </div>
      {ending && <EndGame game={ending} onDone={() => setEnding(null)} onClose={() => setEnding(null)} />}
    </div>
  );
};
export default Watch;
