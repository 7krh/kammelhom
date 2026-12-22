import React, { useEffect, useRef, useState } from 'react';
import { preloadCoreCardAssets } from './components/cards/cardAssets';
import { DiscordIdentity, initDiscordIdentity } from './discord/sdk';
import { useGameSocket } from './net/useGameSocket';
import { DiscordOnlyGate } from './components/lobby/DiscordOnlyGate';
import { LobbyScreen } from './components/lobby/LobbyScreen';
import type { GameTable as GameTableType } from './components/table/GameTable';
import { dir, t, useLang } from './i18n';

/** The table a player was at when the page reloaded for its missing file. Kept until the file loads. */
const RELOADED = 'kammelhom_reloaded';

export const App: React.FC = () => {
  const [identity, setIdentity] = useState<DiscordIdentity | null>(null);
  const lang = useLang();
  const [signInFailed, setSignInFailed] = useState(false);
  const game = useGameSocket(identity?.session ?? null);

  useEffect(() => {
    initDiscordIdentity().then(setIdentity, (err) => {
      console.error('Sign-in failed:', err);
      setSignInFailed(true);
    });
  }, []);

  // Read when the connection comes back, without running the effect on every move
  const liveRef = useRef(game);
  liveRef.current = game;
  const returnTo = useRef(sessionStorage.getItem(RELOADED));

  // The table is a separate file, so the menu opens sooner. It loads right away, before anyone clicks.
  const [GameTable, setGameTable] = useState<typeof GameTableType | null>(null);
  const playing = Boolean(game.match);
  useEffect(() => {
    if (GameTable) return;
    let failures = 0;
    let stopped = false;
    let retry = 0;
    const load = () =>
      import('./components/table/GameTable').then(
        (m) => {
          sessionStorage.removeItem(RELOADED);
          setGameTable(() => m.GameTable);
        },
        () => {
          if (stopped) return;
          failures += 1;
          // The server may have a newer version without this file. Only a reload helps, and only once.
          if (playing && failures > 3 && sessionStorage.getItem(RELOADED) === null) {
            sessionStorage.setItem(RELOADED, liveRef.current.match?.roomId ?? '');
            window.location.reload();
            return;
          }
          retry = window.setTimeout(load, 1500);
        }
      );
    void load();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
    };
  }, [GameTable, playing]);

  // Pictures wait until the menu works. The rug goes first: it is the biggest and covers the table.
  useEffect(() => {
    if (!game.connected) return;
    const rug = new Image();
    rug.onload = rug.onerror = preloadCoreCardAssets;
    rug.src = '/assets/table/sadu-flat.webp';
  }, [game.connected]);

  // Automatically sync Discord account & saved voice/audio preferences upon connection
  useEffect(() => {
    if (!identity || identity.discordOnlyBlocked || !game.connected) return;
    void game.syncAccount({ displayName: identity.username }).then(async ({ ok }) => {
      // Reconnected during a game: the new connection has to take its seat again
      const { match, meta, joinRoom, leaveRoom, showToast } = liveRef.current;
      const reloadedAt = returnTo.current;
      returnTo.current = null;
      if (ok && !match && reloadedAt) {
        void joinRoom({ roomId: reloadedAt, playerName: identity.username, rejoin: true });
      }
      if (!ok || !match) return;
      const { roomId, phase } = match;
      const spectate = Boolean(meta.isSpectator);
      const rejoin = !spectate && phase !== 'waiting' && phase !== 'match_over';
      const joined = await joinRoom({ roomId, playerName: identity.username, spectate, rejoin });
      if (joined.ok) return;
      leaveRoom();
      showToast('انتهت الجلسة أثناء انقطاع الاتصال');
    });
  }, [identity, game.connected, game.syncAccount]);

  if (!identity || game.sessionExpired) {
    return (
      <div
        dir={dir()}
        className="kammelhom-lobby-bg min-h-screen w-screen flex flex-col gap-4 items-center justify-center text-[#4a3a2c] font-bold text-base"
      >
        {signInFailed || game.sessionExpired ? (
          <>
            {t('تعذر تسجيل الدخول')}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-gold px-5 py-2 rounded-xl cursor-pointer"
            >
              {t('حاول مرة ثانية')}
            </button>
          </>
        ) : (
          t('جاري التحميل...')
        )}
      </div>
    );
  }

  if (identity.discordOnlyBlocked) {
    return <DiscordOnlyGate />;
  }

  return (
    <>
      {game.match && (!game.connected || !GameTable) && (
        <div
          dir={dir()}
          role="status"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[60] animate-modal-in bg-[var(--night-700)] border-2 border-[#c9973a] text-[#f8ebcf] px-5 py-2 rounded-full text-sm font-bold shadow-2xl whitespace-nowrap"
        >
          {t(game.connected ? 'جاري التحميل...' : 'انقطع الاتصال، جاري الرجوع...')}
        </div>
      )}

      {game.toast && (
        <div
          dir={dir()}
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] animate-modal-in bg-[var(--night-700)] border-2 border-[#c9973a] text-[#f8ebcf] px-5 py-2 rounded-full text-xs sm:text-sm font-bold shadow-2xl"
        >
          {t(game.toast)}
        </div>
      )}

      {!game.match || !GameTable ? (
        <LobbyScreen
          key={lang}
          connected={game.connected}
          account={game.account}
          discordName={identity.username}
          discordAvatarUrl={identity.avatarUrl}
          discordInstanceId={identity.instanceId}
          activeRoomId={game.activeRoomId}
          rooms={game.rooms}
          onRefreshRooms={game.refreshRooms}
          onUpdatePrefs={game.updatePreferences}
          onJoinRoom={game.joinRoom}
        />
      ) : (
        <GameTable
          key={lang}
          match={game.match}
          meta={game.meta}
          connected={game.connected}
          inDiscord={identity.inDiscord}
          preferences={game.account?.preferences}
          onUpdatePrefs={game.updatePreferences}
          onUpdateSettings={game.updateSettings}
          onSwitchSeat={game.switchSeat}
          onStartGame={game.startGame}
          onCut={game.cutDeckAction}
          onBid={game.bid}
          onDouble={game.doubleAction}
          onDeclareProjects={game.declareProjectsAction}
          onPlayCard={game.playCardAction}
          onClaimSawa={game.claimSawaAction}
          onAcceptSawa={game.acceptSawaAction}
          onTakeTrick={game.takeTrickAction}
          onOpenQayd={game.openQaydAction}
          onCancelQayd={game.cancelQaydAction}
          onSubmitQayd={game.submitQaydAction}
          onQuickQayd={game.quickQaydAction}
          onDismissQaydVerdict={game.dismissQaydVerdictAction}
          onNextRound={game.nextRound}
          onToggleAutoPlay={game.toggleAutoPlay}
          onReturnFromAfk={game.returnFromAfk}
          onSendChat={game.sendChat}
          onSendEmote={game.sendEmote}
          onLeave={game.leaveRoom}
          onNotify={game.showToast}
        />
      )}
    </>
  );
};

export default App;
