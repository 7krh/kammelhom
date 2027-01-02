import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lazy } from './lazy';
import { Screens } from './animations/Screens';
import { campReady } from './layout/RoomLife';
import { preloadCoreCardAssets, preloadSeats, rugUrl } from './components/cards/cardAssets';
import { DiscordIdentity, initDiscordIdentity, isDevInDiscord, realGameInDiscord } from './discord/sdk';
import { useGameSocket } from './net/useGameSocket';
import type { SettingsSection } from './components/lobby/AccountSettingsModal';
import { BusyLine } from './components/BusyLine';
import { Logo } from './components/Logo';
import { usePip } from './discord/pip';
import { PipCover } from './components/lobby/PipCover';
import { DiscordOnlyGate } from './components/lobby/DiscordOnlyGate';
import { LobbyDialog, SUPPORT_MAIL } from './components/lobby/LobbyParts';
import { LobbyScreen, type LobbyPage } from './components/lobby/LobbyScreen';
import type { SupportStart } from './components/support/SupportWindow';
import { ErrorBoundary } from './components/report/ErrorBoundary';
import type { GameTable as GameTableType } from './components/table/GameTable';
import { turnSeatOf } from './gameplay/turn';
import { dir, t, useLang } from './i18n';
import { setApiToken, useMe } from './online/api';
import { settings } from './settings';
import { openSplash } from './splash';

const AccountSettingsModal = lazy(() => import('./components/lobby/AccountSettingsModal'));
const SupportWindow = lazy(() => import('./components/support/SupportWindow'));
const HowToPlay = lazy(() => import('./components/help/HowToPlay'));
const ResultDialog = lazy(() => import('./components/ranked/QueueLayer').then((m) => ({ default: m.ResultDialog })));

/** The table a player was at when the page reloaded for its missing file. Kept until the file loads. */
const RELOADED = 'kammelhom_reloaded';

/** The table whose room this page is in, so a reload before the match goes back there. */
const WAITING_AT = 'kammelhom_waiting_at';

const SIGN_IN_RESULTS: Record<string, string> = {
  ok: 'تم تسجيل الدخول',
  linked: 'تمت إضافة طريقة الدخول',
  failed: 'ما اكتمل تسجيل الدخول، حاول مرة ثانية',
};

/** How signing in went, if the page was just sent back from there. Taken out of the address. */
const signInResult = (() => {
  const url = new URL(window.location.href);
  const result = url.searchParams.get('signin');
  if (result === null) return null;
  url.searchParams.delete('signin');
  window.history.replaceState(null, '', url);
  return result;
})();

/** The table of an opened invite link. Kept here, because signing in may leave the page. */
const INVITE = 'kammelhom_invite';
(() => {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('table');
  if (code === null) return;
  url.searchParams.delete('table');
  window.history.replaceState(null, '', url);
  if (/^[A-Z0-9]{4,10}$/i.test(code)) sessionStorage.setItem(INVITE, code.toUpperCase());
})();

const Game: React.FC = () => {
  const [identity, setIdentity] = useState<DiscordIdentity | null>(null);
  const lang = useLang();
  const pip = usePip();
  const [signInFailed, setSignInFailed] = useState(false);
  const game = useGameSocket(identity?.session ?? null, identity?.instanceId);
  const { me, reload: reloadMe } = useMe(Boolean(identity && !identity.discordOnlyBlocked));
  const [invite, setInvite] = useState(() => sessionStorage.getItem(INVITE));
  const [page, setPage] = useState<LobbyPage>('home');
  /** Kept outside the menu and the table, so it stays open when the language changes. */
  const [settingsAt, setSettingsAt] = useState<SettingsSection | null>(null);
  /** Kept here, so what somebody is writing survives the start of a match. */
  const [support, setSupport] = useState<SupportStart | null>(null);
  const [learning, setLearning] = useState(false);
  const [devSignIn, setDevSignIn] = useState(signInResult === 'needed');
  const [usedByOther, setUsedByOther] = useState(signInResult === 'USED_BY_OTHER');

  useEffect(() => {
    const text = signInResult && SIGN_IN_RESULTS[signInResult];
    if (text) game.showToast(text);
    initDiscordIdentity().then((found) => {
      setApiToken(found.inDiscord ? found.session : null);
      setIdentity(found);
    }, (err) => {
      console.error('Sign-in failed:', err);
      setSignInFailed(true);
    });
  }, []);

  useEffect(() => {
    if (game.told > 0) void reloadMe();
  }, [game.told, reloadMe]);

  // Read when the connection comes back, without running the effect on every move
  const liveRef = useRef(game);
  liveRef.current = game;
  const returnTo = useRef(sessionStorage.getItem(RELOADED));
  const waitedAt = useRef(sessionStorage.getItem(WAITING_AT));
  const waitingAt = game.match?.phase === 'waiting' && !game.meta.isSpectator ? game.match.roomId : null;
  useEffect(() => {
    if (waitingAt) sessionStorage.setItem(WAITING_AT, waitingAt);
    else sessionStorage.removeItem(WAITING_AT);
  }, [waitingAt]);

  // The table is a separate file, so the menu opens sooner. It loads right away, before anyone clicks.
  const [GameTable, setGameTable] = useState<typeof GameTableType | null>(null);
  const playing = Boolean(game.match);
  useEffect(() => setSettingsAt(null), [playing]);
  // The fire of the lost connection has to be here before the connection is gone
  useEffect(() => {
    if (playing && settings().look === 'camp') new Image().src = 'assets/look/fire-note.webp';
  }, [playing]);
  // Asked for before the table is drawn, or the browser takes everything on it in the order of the page
  useLayoutEffect(() => {
    if (liveRef.current.match) preloadSeats(Object.values(liveRef.current.match.players).map((p) => p.avatarUrl));
  }, [playing]);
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
    // Nobody is at the table yet: first what they see now
    void campReady().then(() => {
      const rug = new Image();
      rug.fetchPriority = 'high';
      rug.onload = rug.onerror = preloadCoreCardAssets;
      rug.src = rugUrl();
    });
  }, [game.connected]);

  // Without a connection the fires of the camp go down and evening comes over the table (look.css)
  useEffect(() => {
    document.documentElement.toggleAttribute('data-offline', !game.connected);
  }, [game.connected]);

  // Automatically sync Discord account & saved voice/audio preferences upon connection
  useEffect(() => {
    if (!identity || identity.discordOnlyBlocked || !game.connected) return;
    void game.syncAccount({ displayName: identity.username }).then(async ({ ok, activeRoomId }) => {
      // Reconnected during a game: the new connection has to take its seat again
      const { match, meta, joinRoom, leaveRoom, showToast } = liveRef.current;
      const waited = waitedAt.current === activeRoomId && !invite ? waitedAt.current : null;
      const reloadedAt = returnTo.current || waited;
      returnTo.current = waitedAt.current = null;
      if (ok && !match && reloadedAt) {
        void joinRoom({ roomId: reloadedAt, playerName: identity.username, rejoin: true });
      }
      if (!ok || !match) return;
      const { roomId, phase } = match;
      const spectate = Boolean(meta.isSpectator);
      const rejoin = !spectate && phase !== 'match_over';
      const joined = await joinRoom({ roomId, playerName: identity.username, spectate, rejoin });
      if (joined.ok) return;
      leaveRoom();
      showToast('انتهت الجلسة أثناء انقطاع الاتصال');
    });
  }, [identity, game.connected, game.syncAccount]);

  // Back in the menu: the match that just ended has changed the results
  const wasAtTable = useRef(false);
  useEffect(() => {
    const isAtTable = game.match !== null;
    if (wasAtTable.current && !isAtTable && identity && game.connected) void game.syncAccount({ displayName: identity.username });
    wasAtTable.current = isAtTable;
  }, [game.match === null]);

  // Something can be seen under the closed tent
  const ready = Boolean(identity) || signInFailed || game.sessionExpired;
  useLayoutEffect(() => {
    if (ready) openSplash();
  }, [ready]);

  if (!identity || game.sessionExpired) {
    return (
      <div
        dir={dir()}
        className={`kammelhom-lobby-bg ${ready ? 'camp-night' : ''} min-h-screen w-screen flex flex-col gap-4 items-center justify-center text-[#f8ebcf] font-bold text-base`}
      >
        {ready && <Logo className="lobby-logo mb-2" />}
        {(signInFailed || game.sessionExpired) && isDevInDiscord() ? (
          <>
            <p className="px-6 text-center">{t('ما قدرنا ندخلك نسخة التطوير. ارجع للعبة وافتحها من حسابك مرة ثانية.')}</p>
            <a
              href={realGameInDiscord()}
              data-testid="dev-door-back"
              className="btn-gold h-11 px-5 rounded-xl flex items-center cursor-pointer"
            >
              {t('ارجع للعبة')}
            </a>
          </>
        ) : signInFailed || game.sessionExpired ? (
          <>
            <p className="px-6 text-center">
              {game.sessionExpired
                ? t('انتهى تسجيل دخولك على هذا الجهاز. افتح اللعبة وادخل حسابك مرة ثانية.')
                : t('تعذر تسجيل الدخول')}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-gold h-11 px-5 rounded-xl cursor-pointer"
            >
              {game.sessionExpired ? t('افتح اللعبة') : t('حاول مرة ثانية')}
            </button>
            <p className="px-6 text-center text-sm">
              {t('ما تقدر تدخل حسابك؟ اكتب لنا على')} <bdi className="select-all">{SUPPORT_MAIL}</bdi>
            </p>
          </>
        ) : null}
      </div>
    );
  }

  if (identity.discordOnlyBlocked) {
    return <DiscordOnlyGate />;
  }

  return (
    <>
      {game.match && game.connected && !GameTable && (
        <div dir={dir()} role="status" className={`${NOTE} top-20 animate-modal-in text-sm whitespace-nowrap`}>
          {t('جاري التحميل...')}
        </div>
      )}
      {game.match && <LostNote lost={!game.connected} />}

      <Toast text={game.toast} />

      <Screens at={!game.match || !GameTable ? page : game.match.phase === 'waiting' ? 'room' : 'table'} table={game.match?.roomId}>
        {!game.match || !GameTable ? (
          <LobbyScreen
            key={lang}
            connected={game.connected}
            me={me}
            onReloadMe={reloadMe}
            inDiscord={identity.inDiscord}
            dev={identity.dev}
            siteApp={identity.siteApp}
            devSignIn={devSignIn}
            onDevSignInClosed={() => setDevSignIn(false)}
            page={page}
            onPage={setPage}
            notice={game.notice}
            queue={game.queue}
            quick={game.quick}
            onJoinQuick={game.joinQuick}
            onLeaveQuick={game.leaveQuick}
            onJoinQueue={game.joinQueue}
            onLeaveQueue={game.leaveQueue}
            onNotify={game.showToast}
            account={game.account}
            discordName={identity.username}
            discordAvatarUrl={identity.avatarUrl}
            discordInstanceId={identity.instanceId}
            onWatchLeague={game.watchLeague}
            activeRoomId={game.activeRoomId}
            rooms={game.rooms}
            invite={invite}
            onInviteUsed={() => {
              sessionStorage.removeItem(INVITE);
              setInvite(null);
            }}
            settingsOpen={settingsAt !== null || support !== null}
            learning={learning}
            onLearning={setLearning}
            onSupport={() => setSupport(me?.unreadTickets ? 'mine' : 'write')}
            onSettings={setSettingsAt}
            onJoinRoom={game.joinRoom}
            onBeginner={() => game.updatePreferences({ defaultRuleMode: 'guided', defaultTurnTimeoutSec: 30 })}
          />
        ) : (
          // No key for the language: a new table would deal its cards again
          <GameTable
            match={game.match}
            meta={game.meta}
            connected={game.connected}
            inDiscord={identity.inDiscord}
            preferences={game.account?.preferences}
            onUpdatePrefs={game.updatePreferences}
            onSettings={() => setSettingsAt('sound')}
            onUpdateSettings={game.updateSettings}
            onSetSeat={game.setSeat}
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
            onLeave={() => {
              game.clearRankedResult(); // seen at the table already
              game.leaveRoom();
            }}
            onNotify={game.showToast}
            rankedResult={game.rankedResult}
            onReportPlayer={game.reportPlayer}
            onSupport={() => setSupport(me?.unreadTickets ? 'mine' : 'write')}
          />
        )}
      </Screens>
      {pip && (!game.match || !GameTable || game.match.phase === 'waiting') && (
        <PipCover room={game.match?.phase === 'waiting' ? game.match : null} quick={game.quick} name={identity.username} avatarUrl={identity.avatarUrl} />
      )}

      <Suspense>
        {settingsAt && (
          <AccountSettingsModal
            section={game.match && settingsAt === 'account' ? 'sound' : settingsAt}
            onSection={setSettingsAt}
            table={
              game.match
                ? { myTurn: !game.meta.isSpectator && turnSeatOf(game.match) === game.match.viewerSeat }
                : undefined
            }
            me={me}
            inDiscord={identity.inDiscord}
            onReloadMe={reloadMe}
            onSupport={setSupport}
            onHowTo={() => setLearning(true)}
            account={game.account}
            fallbackName={identity.username}
            fallbackAvatarUrl={identity.avatarUrl}
            onUpdatePrefs={game.updatePreferences}
            onClose={() => setSettingsAt(null)}
          />
        )}
        {support && (
          <SupportWindow
            start={support}
            me={me}
            screen={game.match ? `table/${game.match.phase}` : `menu/${page}`}
            told={game.told}
            onReloadMe={reloadMe}
            onClose={() => setSupport(null)}
          />
        )}
        {learning && game.match && <HowToPlay onClose={() => setLearning(false)} />}
        {game.rankedResult && !game.match && (
          <ResultDialog result={game.rankedResult} onClose={game.clearRankedResult} />
        )}
      </Suspense>
      {usedByOther && (
        <LobbyDialog
          title={t('مربوطة بحساب ثاني')}
          testId="used-by-other"
          maxWidth="max-w-sm"
          onClose={() => setUsedByOther(false)}
        >
          <p className="text-base font-semibold leading-relaxed">
            {t('طريقة الدخول اللي اخترتها لها حساب ثاني في اللعبة، والحسابات ما تندمج. إذا تبي ذاك الحساب، سجّل خروجك وادخل بها. وإذا تبيها هنا، ادخل ذاك الحساب وأزلها منه أول.')}
          </p>
          <button
            type="button"
            onClick={() => setUsedByOther(false)}
            className="btn-sand w-full h-12 mt-5 mb-1 rounded-xl font-bold cursor-pointer"
          >
            {t('فهمت')}
          </button>
        </LobbyDialog>
      )}
    </>
  );
};

const NOTE =
  'fixed left-1/2 -translate-x-1/2 z-[60] bg-[#f8ebcf] border-2 border-[var(--line)] text-[var(--night-700)] px-5 py-2 rounded-2xl font-bold shadow-[0_3px_0_var(--line),0_12px_24px_rgba(0,0,0,0.35)]';

/** Its fire is nearly out while the connection is gone. When it is back the fire catches, and the note leaves. */
const LostNote: React.FC<{ lost: boolean }> = ({ lost }) => {
  const [shown, setShown] = useState(lost);
  useEffect(() => {
    if (lost) return setShown(true);
    const timer = window.setTimeout(() => setShown(false), 420);
    return () => window.clearTimeout(timer);
  }, [lost]);
  if (!lost && !shown) return null;
  return (
    <div dir={dir()} role="status" data-back={!lost || undefined} className={`${NOTE} lost-note top-20 animate-modal-in text-sm whitespace-nowrap`}>
      <span className="lost-fire" aria-hidden="true"><i /><i /></span>
      {t('انقطع الاتصال، جاري الرجوع...')}
    </div>
  );
};

/** Keeps its last text while it fades out. */
const Toast: React.FC<{ text: string | null }> = ({ text }) => {
  const last = useRef('');
  if (text) last.current = text;
  return (
    <div
      dir={dir()}
      role="status"
      className={`${NOTE} top-4 w-max max-w-[calc(100vw-1.5rem)] text-sm text-center pointer-events-none transition-[opacity,transform,visibility] duration-200 ease-out ${text ? '' : 'invisible opacity-0 [transform:translateY(-12px)]'}`}
    >
      {last.current && t(last.current)}
    </div>
  );
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <Game />
    <BusyLine />
  </ErrorBoundary>
);

export default App;
