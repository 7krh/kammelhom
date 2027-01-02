import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lazy } from '../../lazy';
import type { Me, OnlineFailure, QueueStatus, QuickStatus, SiteNotice as Notice } from '@kammelhom/engine';
import type { JoinAnswer, JoinParams, PublicRoomSummary, UserAccount } from '../../net/useGameSocket';
import { dir, t } from '../../i18n';
import { Logo } from '../Logo';
import { HomeScene } from '../../layout/RoomLife';
import { useSettings } from '../../settings';
import { HomePage } from './HomePage';
import { LobbyHeader } from './LobbyHeader';
import { LobbyFooter, type SiteApp } from './LobbyFooter';
import { LobbyDialog, type TableRules } from './LobbyParts';
import { canSit } from './OpenTables';
import type { SettingsSection } from './AccountSettingsModal';
import { OpenTableDialog } from './OpenTableDialog';
import { PasswordDialog } from './PasswordDialog';
import { Beginner, wasAsked } from '../help/Beginner';
import { SiteNotice, StaffNote } from '../SiteNotice';

// Loaded when opened, so the menu itself stays small
const RankedScreen = lazy(() => import('../ranked/RankedScreen'));
const LeaguesScreen = lazy(() => import('../leagues/LeaguesScreen'));
const SignInDialog = lazy(() => import('../account/SignIn'));
const QueueBar = lazy(() => import('../ranked/QueueLayer').then((m) => ({ default: m.QueueBar })));
const HowToPlay = lazy(() => import('../help/HowToPlay'));
const NobodyDialog = lazy(() => import('./QuickPlay').then((m) => ({ default: m.NobodyDialog })));

export type LobbyPage = 'home' | 'ranked' | 'leagues';

interface LobbyScreenProps {
  connected: boolean;
  me: Me | null;
  onReloadMe: () => void;
  inDiscord: boolean;
  /** Set on the dev site: where the real game is. */
  dev?: { realGame?: string };
  /** Set on the website only. */
  siteApp?: SiteApp;
  /** The dev site sent this player here to sign in. */
  devSignIn: boolean;
  onDevSignInClosed: () => void;
  /** Kept outside, so the menu opens where it was before the match. */
  page: LobbyPage;
  onPage: (page: LobbyPage) => void;
  notice: Notice | null;
  queue: QueueStatus | null;
  quick: QuickStatus | null;
  onJoinQuick: (playerName: string) => Promise<OnlineFailure | null>;
  onLeaveQuick: () => void;
  onJoinQueue: () => Promise<OnlineFailure | null>;
  onLeaveQueue: () => void;
  onNotify: (text: string) => void;
  account: UserAccount | null;
  discordName: string;
  discordAvatarUrl?: string;
  discordInstanceId?: string;
  activeRoomId: string | null;
  rooms: PublicRoomSummary[];
  /** The list is short; a season's page needs all of its tables. */
  onWatchLeague: (leagueId: string) => void;
  /** A table from a link that was opened. */
  invite: string | null;
  onInviteUsed: () => void;
  /** The settings or support are open in front of the menu. */
  settingsOpen: boolean;
  /** Kept outside: the settings open it too. */
  learning: boolean;
  onLearning: (open: boolean) => void;
  onSupport: () => void;
  onSettings: (section: SettingsSection) => void;
  onJoinRoom: (params: JoinParams, quiet?: boolean) => Promise<JoinAnswer>;
  /** New to Baloot: the game stops wrong cards, and there is more time. */
  onBeginner: () => Promise<unknown>;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  connected,
  me,
  onReloadMe,
  inDiscord,
  dev,
  siteApp,
  devSignIn,
  onDevSignInClosed,
  page,
  onPage,
  notice,
  queue,
  quick,
  onJoinQuick,
  onLeaveQuick,
  onJoinQueue,
  onLeaveQueue,
  onNotify,
  account,
  discordName,
  discordAvatarUrl,
  discordInstanceId,
  activeRoomId,
  rooms,
  onWatchLeague,
  invite,
  onInviteUsed,
  settingsOpen,
  learning,
  onLearning,
  onSupport,
  onSettings,
  onJoinRoom,
  onBeginner,
}) => {
  const { look } = useSettings();
  const [signingIn, setSigningIn] = useState(false);
  /** What a new player pressed, until they said whether they know the game. */
  const [asking, setAsking] = useState<{ play: () => void } | null>(null);
  const [opening, setOpening] = useState<'menu' | 'friends' | null>(null);
  const [locked, setLocked] = useState<{ roomId: string; spectate: boolean } | null>(null);
  const [inviteProblem, setInviteProblem] = useState<string | null>(null);
  /** The search whose player chose to keep waiting. Asked once per search. */
  const [waitingOn, setWaitingOn] = useState<number | null>(null);

  const displayName = me && me.name !== 'لاعب' ? me.name : t(account?.displayName || discordName || 'لاعب');
  const avatarUrl = me?.avatarUrl || account?.avatarUrl || discordAvatarUrl;
  const canSignIn = Boolean(me?.guest && me.available.length > 0 && !inDiscord);
  const unread = Boolean(me?.unreadTickets);
  const signIn = canSignIn ? () => setSigningIn(true) : undefined;
  const defaults: TableRules = {
    ruleMode: account?.preferences.defaultRuleMode ?? 'qayd',
    turnTimeoutSec: account?.preferences.defaultTurnTimeoutSec ?? 15,
  };

  const join = (params: Partial<JoinParams>) =>
    onJoinRoom(
      {
        playerName: displayName,
        voiceActor: account?.preferences.voiceActor ?? 'voice-1',
        discordInstanceId,
        ...params,
      },
      true
    );

  /** Goes to a table that exists, and asks for its password if it has one. */
  const joinTable = async (roomId: string, spectate = false, onProblem = onNotify) => {
    const room = rooms.find((r) => r.roomId === roomId);
    if (room?.hasPassword && roomId !== activeRoomId) return setLocked({ roomId, spectate });
    const res = await join({ roomId, spectate });
    if (res.ok) return;
    if (res.needsPassword) setLocked({ roomId, spectate });
    else onProblem(res.error ?? 'حدث خطأ غير متوقع');
  };
  const joinListed = (room: PublicRoomSummary) => void joinTable(room.roomId, !canSit(room));

  const playBots = async () => {
    const res = await join({ soloBots: true, settings: { ...defaults, targetScore: 152 } });
    if (!res.ok) onNotify(res.error ?? 'حدث خطأ غير متوقع');
  };

  const playQuick = async () => {
    const failure = await onJoinQuick(displayName);
    if (failure) onNotify((await import('../../online/text')).explain(failure));
  };

  const firstAsk = (play: () => void) => {
    if (account?.stats.played === 0 && !wasAsked()) setAsking({ play });
    else play();
  };

  // The account is known once the server is ready for this player
  const ready = connected && account !== null;
  // Their pages open without a wait
  useEffect(() => {
    if (!ready) return;
    RankedScreen.ready();
    LeaguesScreen.ready();
  }, [ready]);

  const inviteTaken = useRef(false);
  useEffect(() => {
    if (!ready || !invite || inviteTaken.current) return;
    inviteTaken.current = true;
    onInviteUsed();
    void joinTable(invite, false, setInviteProblem);
  }, [ready, invite]);

  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => void scroller.current!.scrollTo(0, 0), [page]); // every page opens at its top

  const windowOpen = Boolean(settingsOpen || signingIn || devSignIn || learning || asking || opening || locked || inviteProblem);

  return (
    <div
      ref={scroller}
      dir={dir()}
      data-testid="lobby-screen"
      data-home={page === 'home' || undefined}
      className="kammelhom-lobby-bg safe-page h-dvh w-screen overflow-y-auto flex flex-col"
    >
      {page === 'home' && look === 'camp' && <HomeScene />}
      <LobbyHeader
        name={displayName}
        avatarUrl={avatarUrl}
        connected={connected}
        stats={account?.stats}
        dev={dev}
        onSignIn={signIn}
        onAccount={() => onSettings('account')}
        unread={unread}
        onSettings={() => onSettings(unread ? 'support' : 'sound')}
      />

      <SiteNotice message={notice?.message ?? null} />
      {me?.told && <StaffNote key={me.told.id} told={me.told} onClosed={onReloadMe} />}

      <Suspense>
        {queue && <QueueBar status={queue} connected={connected} onLeave={onLeaveQueue} />}
        {quick && page !== 'home' && <QueueBar status={quick} connected={connected} onLeave={onLeaveQuick} />}
      </Suspense>

      {page === 'home' ? (
        <>
          <HomePage
            name={displayName}
            avatarUrl={avatarUrl}
            connected={connected}
            rooms={rooms}
            activeRoomId={activeRoomId}
            voiceRoom={discordInstanceId ? rooms.find((r) => r.discordInstanceId === discordInstanceId) : undefined}
            quick={quick}
            onQuick={() => firstAsk(() => void playQuick())}
            onLeaveQuick={onLeaveQuick}
            onBots={() => firstAsk(() => void playBots())}
            onOpenTable={() => setOpening('menu')}
            onPage={onPage}
            onJoinCode={(code) => void joinTable(code)}
            onJoinListed={joinListed}
          />
          <LobbyFooter app={siteApp} unread={unread} onSupport={onSupport} onLooks={() => onSettings('look')} onHowTo={() => onLearning(true)} />
        </>
      ) : (
        <Suspense
          fallback={
            <div role="status" className="lobby-wait m-auto flex flex-col items-center gap-3 text-base font-bold text-[#f8ebcf]">
              <Logo hidden wait className="h-28" />
              {t('جاري التحميل...')}
            </div>
          }
        >
          {page === 'ranked' ? (
            <RankedScreen
              key={me?.id}
              connected={connected}
              searching={Boolean(queue)}
              onJoinQueue={onJoinQueue}
              onLeaveQueue={onLeaveQueue}
              onSignIn={signIn}
              onBack={() => onPage('home')}
            />
          ) : (
            <LeaguesScreen
              key={me?.id}
              connected={connected}
              rooms={rooms}
              onWatchLeague={onWatchLeague}
              onJoinTable={(where) =>
                void join(where).then((res) => {
                  if (!res.ok && res.error) onNotify(res.error);
                })
              }
              onSignIn={signIn}
              onNotify={onNotify}
              onBack={() => onPage('home')}
            />
          )}
        </Suspense>
      )}

      <Suspense>
        {canSignIn && (signingIn || devSignIn) && (
          <SignInDialog
            available={me!.available}
            forDev={devSignIn}
            onClose={() => {
              setSigningIn(false);
              onDevSignInClosed();
            }}
          />
        )}
        {learning && (
          <HowToPlay
            canPlay={connected}
            onTry={() => {
              onLearning(false);
              void playBots();
            }}
            onClose={() => onLearning(false)}
          />
        )}
        {quick && connected && !windowOpen && waitingOn !== quick.waitingSince && (
          <NobodyDialog
            status={quick}
            table={rooms
              .filter((r) => canSit(r) && !r.hasPassword && !r.contest)
              .sort((a, b) => b.playerCount - a.playerCount)[0]}
            onJoinTable={joinListed}
            onBots={() => void playBots()}
            onOpenTable={() => {
              setWaitingOn(quick.waitingSince);
              setOpening('friends');
            }}
            onKeepWaiting={() => setWaitingOn(quick.waitingSince)}
          />
        )}
      </Suspense>

      {asking && (
        <Beginner
          onClose={() => setAsking(null)}
          onAnswer={(knows) => {
            setAsking(null);
            if (knows) return asking.play();
            void onBeginner();
            onLearning(true);
          }}
        />
      )}
      {opening && (
        <OpenTableDialog
          forFriends={opening === 'friends'}
          defaults={defaults}
          connected={connected}
          inDiscord={inDiscord}
          onOpen={join}
          onClose={() => setOpening(null)}
        />
      )}
      {locked && (
        <PasswordDialog
          roomId={locked.roomId}
          onEnter={(password) => join({ ...locked, password })}
          onClose={() => setLocked(null)}
        />
      )}
      {inviteProblem && (
        <LobbyDialog
          title={t('ما قدرنا ندخلك الجلسة')}
          testId="invite-problem"
          maxWidth="max-w-sm"
          onClose={() => setInviteProblem(null)}
        >
          <p className="text-base font-semibold leading-relaxed">
            {t(inviteProblem)}
            {inviteProblem !== 'صاحب الجلسة أخرجك منها' && (
              <>
                <br />
                {t('يمكن أصحابك قفلوها. اطلب منهم رابط جديد، أو افتح جلسة وأرسل لهم رابطها.')}
              </>
            )}
          </p>
          <div className="grid grid-cols-2 gap-2.5 mt-5 mb-1">
            <button
              type="button"
              onClick={() => setInviteProblem(null)}
              className="btn-sand h-12 rounded-xl font-bold cursor-pointer"
            >
              {t('فهمت')}
            </button>
            <button
              type="button"
              onClick={() => {
                setInviteProblem(null);
                setOpening('friends');
              }}
              className="btn-go h-12 rounded-xl font-bold cursor-pointer"
            >
              {t('افتح جلسة')}
            </button>
          </div>
        </LobbyDialog>
      )}
    </div>
  );
};
