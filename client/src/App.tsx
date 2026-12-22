import React, { useEffect, useRef, useState } from 'react';
import { DiscordIdentity, initDiscordIdentity } from './discord/sdk';
import { useGameSocket } from './net/useGameSocket';
import { DiscordOnlyGate } from './components/lobby/DiscordOnlyGate';
import { LobbyScreen } from './components/lobby/LobbyScreen';
import { GameTable } from './components/table/GameTable';
import { dir, t, useLang } from './i18n';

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

  // Automatically sync Discord account & saved voice/audio preferences upon connection
  useEffect(() => {
    if (!identity || identity.discordOnlyBlocked || !game.connected) return;
    void game.syncAccount({ displayName: identity.username }).then(async ({ ok, activeRoomId }) => {
      // Reconnected during a game: the new connection has to take its seat again
      const { match, meta, joinRoom, leaveRoom, showToast } = liveRef.current;
      if (!ok || !match) return;
      const { roomId, phase } = match;
      const spectate = Boolean(meta.isSpectator);
      const stillThere =
        spectate || activeRoomId === roomId || phase === 'waiting' || phase === 'match_over';
      if (stillThere) {
        const joined = await joinRoom({ roomId, playerName: identity.username, spectate });
        if (joined.ok) return;
      }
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
      {game.match && !game.connected && (
        <div
          dir={dir()}
          role="status"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[60] animate-modal-in bg-slate-950/95 border border-amber-400/70 text-amber-200 px-5 py-2 rounded-full text-sm font-bold shadow-2xl whitespace-nowrap"
        >
          {t('انقطع الاتصال، جاري الرجوع...')}
        </div>
      )}

      {game.toast && (
        <div
          dir={dir()}
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] animate-modal-in bg-slate-950/95 border border-amber-400/70 text-amber-200 px-5 py-2 rounded-full text-xs sm:text-sm font-bold shadow-2xl"
        >
          {t(game.toast)}
        </div>
      )}

      {!game.match ? (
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
