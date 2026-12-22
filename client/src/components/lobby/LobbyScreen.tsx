import React, { Suspense, lazy, useMemo, useState } from 'react';
import type { MatchSettings, Me, OnlineFailure, QueueStatus } from '@kammelhom/engine';
import {
  Bot,
  Clock,
  Eye,
  LoaderCircle,
  Lock,
  LogIn,
  Play,
  Plus,
  RefreshCw,
  Settings,
  TriangleAlert,
  Trophy,
  Undo2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEngine } from '../../audio/sounds';
import {
  JoinParams,
  PublicRoomSummary,
  UserAccount,
  UserPreferences,
} from '../../net/useGameSocket';
import { Avatar, Choice, LobbyDialog } from './LobbyParts';
import { dir, setLang, t, useLang } from '../../i18n';

// Loaded when opened, so the menu itself stays small
const AccountSettingsModal = lazy(() => import('./AccountSettingsModal'));
const RankedScreen = lazy(() => import('../ranked/RankedScreen'));
const LeaguesScreen = lazy(() => import('../leagues/LeaguesScreen'));
const SignInDialog = lazy(() => import('../account/SignIn'));
const ReportDialog = lazy(() => import('../report/ReportDialog'));
const QueueBar = lazy(() => import('../ranked/QueueLayer').then((m) => ({ default: m.QueueBar })));

export type LobbyPage = 'home' | 'ranked' | 'leagues';

interface LobbyScreenProps {
  connected: boolean;
  me: Me | null;
  onReloadMe: () => void;
  inDiscord: boolean;
  /** Set on the dev site: where the real game is. */
  dev?: { realGame?: string };
  /** The dev site sent this player here to sign in. */
  devSignIn: boolean;
  onDevSignInClosed: () => void;
  /** Kept outside, so the menu opens where it was before the match. */
  page: LobbyPage;
  onPage: (page: LobbyPage) => void;
  queue: QueueStatus | null;
  onJoinQueue: () => Promise<OnlineFailure | null>;
  onLeaveQueue: () => void;
  onNotify: (text: string) => void;
  account: UserAccount | null;
  discordName: string;
  discordAvatarUrl?: string;
  discordInstanceId?: string;
  activeRoomId: string | null;
  rooms: PublicRoomSummary[];
  onRefreshRooms: () => void;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onJoinRoom: (params: JoinParams) => Promise<{
    ok: boolean;
    needsPassword?: boolean;
    error?: string;
  }>;
}

type RoomFilter = 'all' | 'qayd' | 'guided' | 'open' | 'locked';

const TIMER_OPTIONS: Array<{ value: 0 | 10 | 15 | 30; label: string }> = [
  { value: 10, label: '10ث' },
  { value: 15, label: '15ث' },
  { value: 30, label: '30ث' },
  { value: 0, label: 'مفتوح' },
];

const mainButton =
  'h-16 lg:h-20 rounded-2xl text-xl lg:text-2xl font-bold flex items-center justify-center gap-x-2.5 cursor-pointer';

const Options: React.FC<{ label: string; className: string; children: React.ReactNode }> = ({
  label,
  className,
  children,
}) => (
  <div role="group" aria-label={label}>
    <div className="text-sm font-bold text-[#d9c7a4] mb-1.5">{label}</div>
    <div className={`grid gap-2 ${className}`}>{children}</div>
  </div>
);

const DialogError: React.FC<{ text: string }> = ({ text }) => (
  <div role="alert" className="flex items-center gap-2 text-sm font-bold text-[#f0c662]">
    <TriangleAlert className="w-4 h-4 shrink-0" />
    {t(text)}
  </div>
);

/** A small rug with its four places empty. */
const EmptyTable: React.FC = () => (
  <svg viewBox="0 0 120 120" className="h-24 lg:h-44 shrink-0" aria-hidden="true" fill="none">
    <g stroke="#7d684c" strokeWidth="2" strokeDasharray="4 4">
      <circle cx="60" cy="12" r="10" />
      <circle cx="60" cy="108" r="10" />
      <circle cx="12" cy="60" r="10" />
      <circle cx="108" cy="60" r="10" />
    </g>
    <rect x="30" y="30" width="60" height="60" rx="3" fill="#17110d" stroke="#c9973a" strokeWidth="2" />
    <path d="M60 37 83 60 60 83 37 60z" stroke="#c9973a" strokeWidth="2" />
    <path d="M60 47 73 60 60 73 47 60z" fill="#e3ac36" />
    <path d="M60 54 66 60 60 66 54 60z" fill="#f8ebcf" />
  </svg>
);

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  connected,
  me,
  onReloadMe,
  inDiscord,
  dev,
  devSignIn,
  onDevSignInClosed,
  page,
  onPage,
  queue,
  onJoinQueue,
  onLeaveQueue,
  onNotify,
  account,
  discordName,
  discordAvatarUrl,
  discordInstanceId,
  activeRoomId,
  rooms,
  onRefreshRooms,
  onUpdatePrefs,
  onJoinRoom,
}) => {
  const lang = useLang();
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [joinCode, setJoinCode] = useState('');
  const [settingsTab, setSettingsTab] = useState<'account' | 'settings' | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [muted, setMuted] = useState(soundEngine.muted);

  // Create session form state
  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [ruleMode, setRuleMode] = useState<'qayd' | 'guided'>(
    account?.preferences.defaultRuleMode ?? 'qayd'
  );
  const [turnTimeoutSec, setTurnTimeoutSec] = useState<0 | 10 | 15 | 30>(
    account?.preferences.defaultTurnTimeoutSec ?? 15
  );
  const [isPrivate, setIsPrivate] = useState(false);
  const [createPassword, setCreatePassword] = useState('');
  const [soloBots, setSoloBots] = useState(false);

  // Locked room password modal state
  const [passwordPromptRoom, setPasswordPromptRoom] = useState<PublicRoomSummary | null>(null);
  const [enteredPassword, setEnteredPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const displayName =
    me && me.name !== 'لاعب' ? me.name : t(account?.displayName || discordName || 'لاعب');
  const avatarUrl = me?.avatarUrl || account?.avatarUrl || discordAvatarUrl;
  const canSignIn = Boolean(me?.guest && me.available.length > 0 && !inDiscord);
  const signIn = canSignIn ? () => setSigningIn(true) : undefined;
  const voiceActor = account?.preferences.voiceActor ?? 'Turki';

  const voiceChannelRoom = useMemo(() => {
    if (!discordInstanceId) return null;
    return rooms.find((r) => r.discordInstanceId === discordInstanceId) ?? null;
  }, [rooms, discordInstanceId]);

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (filter === 'qayd') return r.ruleMode === 'qayd';
      if (filter === 'guided') return r.ruleMode === 'guided';
      if (filter === 'open') return !r.hasPassword;
      if (filter === 'locked') return r.hasPassword;
      return true;
    });
  }, [rooms, filter]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.muted = next;
    if (next) soundEngine.cancelAll();
  };

  const baseIdentity = {
    playerName: displayName,
    voiceActor,
    discordInstanceId,
  };

  const handleQuickPlay = () => {
    const settings: Partial<MatchSettings> = {
      ruleMode: account?.preferences.defaultRuleMode ?? 'qayd',
      turnTimeoutSec: account?.preferences.defaultTurnTimeoutSec ?? 15,
      enableDeckCut: false,
      targetScore: 152,
    };
    void onJoinRoom({
      ...baseIdentity,
      soloBots: true,
      isPrivate: false,
      settings,
    });
  };

  const openCreate = () => {
    setCreateError(null);
    setShowCreate(true);
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const settings: Partial<MatchSettings> = {
      ruleMode,
      turnTimeoutSec,
      enableDeckCut: false,
      targetScore: 152,
    };
    const res = await onJoinRoom({
      ...baseIdentity,
      soloBots,
      isPrivate,
      password: isPrivate ? createPassword.trim() : undefined,
      settings,
    });
    if (!res.ok) setCreateError(res.error ?? 'حدث خطأ غير متوقع');
  };

  const handleRoomClick = async (room: PublicRoomSummary, spectate = false) => {
    if (room.hasPassword) {
      setPasswordPromptRoom(room);
      setEnteredPassword('');
      setPasswordError(null);
      return;
    }
    await onJoinRoom({
      ...baseIdentity,
      roomId: room.roomId,
      spectate,
    });
  };

  const handleSubmitRoomPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordPromptRoom) return;
    const res = await onJoinRoom({
      ...baseIdentity,
      roomId: passwordPromptRoom.roomId,
      password: enteredPassword.trim(),
      spectate: passwordPromptRoom.playerCount >= 4,
    });
    if (res.ok) {
      setPasswordPromptRoom(null);
      setEnteredPassword('');
      setPasswordError(null);
    } else {
      setPasswordError(res.error || 'كلمة المرور غير صحيحة');
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCode.trim().toUpperCase();
    if (!clean) return;
    const matched = rooms.find((r) => r.roomId === clean);
    if (matched?.hasPassword) {
      setPasswordPromptRoom(matched);
      setEnteredPassword('');
      setPasswordError(null);
      return;
    }
    const res = await onJoinRoom({
      ...baseIdentity,
      roomId: clean,
    });
    if (!res.ok && res.needsPassword) {
      setPasswordPromptRoom({
        roomId: clean,
        hostName: '',
        playerCount: 1,
        maxPlayers: 4,
        spectatorCount: 0,
        phase: 'waiting',
        ruleMode: 'qayd',
        turnTimeoutSec: 15,
        targetScore: 152,
        isPrivate: true,
        hasPassword: true,
        createdAt: Date.now(),
      });
      setEnteredPassword('');
      setPasswordError(null);
    }
  };

  const formatTimer = (sec: number) => (sec === 0 ? t('مفتوح') : t('{0}ث', sec));

  return (
    <div
      dir={dir()}
      data-testid="lobby-screen"
      className="kammelhom-lobby-bg h-dvh w-screen overflow-y-auto flex flex-col"
    >
      <header className="topbar-surface shrink-0 py-2">
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-3">
          <button
            type="button"
            data-testid="lobby-me"
            onClick={() => setSettingsTab('account')}
            className="lobby-quiet -ms-1 ps-1 pe-2 min-h-12 rounded-xl flex items-center gap-2.5 min-w-0 text-start cursor-pointer"
          >
            <span className="sr-only">{t('حسابك')}</span>
            <Avatar name={displayName} url={avatarUrl} />
            <span className="min-w-0 leading-tight text-[#f8ebcf]">
              <bdi className="block text-sm sm:text-base font-bold truncate">{displayName}</bdi>
              <span
                role="status"
                className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-[#d9c7a4] whitespace-nowrap"
              >
                <span
                  className={`w-2 h-2 rounded-full ${connected ? 'bg-lime-400' : 'bg-amber-300 animate-pulse motion-reduce:animate-none'}`}
                />
                {connected ? t('متصل') : t('جاري الاتصال...')}
                {connected && account && account.stats.played > 0 && (
                  <span className={`text-[#f0c662] ${signIn ? 'max-sm:hidden' : ''}`}>
                    {t('فوز')} {account.stats.wins}
                  </span>
                )}
              </span>
            </span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {dev && (
              <>
                <span
                  data-testid="dev-marker"
                  className="px-1.5 rounded-md border border-[#c9973a] text-xs font-bold leading-5 text-[#f0c662]"
                >
                  dev
                </span>
                {dev.realGame && (
                  <a
                    href={dev.realGame}
                    data-testid="dev-back"
                    aria-label={t('ارجع للعبة')}
                    className="btn-sand h-11 min-w-11 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-sm font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Undo2 className="w-5 h-5 rtl:-scale-x-100" />
                    <span className="hidden sm:inline">{t('ارجع للعبة')}</span>
                  </a>
                )}
              </>
            )}
            {signIn && (
              <button
                type="button"
                data-testid="lobby-signin"
                onClick={signIn}
                className="btn-go h-11 px-3 rounded-xl flex items-center gap-1.5 text-sm font-bold whitespace-nowrap cursor-pointer"
              >
                <LogIn className="w-5 h-5 rtl:rotate-180 max-sm:hidden" />
                <span className="sm:hidden">{t('سوّ حساب')}</span>
                <span className="max-sm:hidden">{t('ادخل أو سوّ حساب')}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="lobby-language-btn"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              lang={lang === 'ar' ? 'en' : 'ar'}
              aria-label={lang === 'ar' ? 'English' : 'العربية'}
              className="btn-sand h-11 min-w-11 sm:px-3 rounded-xl text-sm font-bold cursor-pointer"
            >
              <span className="sm:hidden">{lang === 'ar' ? 'EN' : 'ع'}</span>
              <span className="hidden sm:inline">{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
            <button
              type="button"
              data-testid="lobby-settings-btn"
              aria-label={t('الإعدادات')}
              onClick={() => setSettingsTab('settings')}
              className="btn-sand h-11 min-w-11 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-sm font-bold cursor-pointer"
            >
              <Settings className="w-5 h-5" />
              <span className="hidden sm:inline">{t('الإعدادات')}</span>
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="btn-sand w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer"
              aria-label={t('الصوت')}
              aria-pressed={!muted}
            >
              {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      <Suspense>
        {queue && <QueueBar status={queue} connected={connected} onLeave={onLeaveQueue} />}
      </Suspense>

      {page !== 'home' && (
        <Suspense
          fallback={
            <div role="status" className="m-auto text-base font-bold text-[#4a3a2c]">
              {t('جاري التحميل...')}
            </div>
          }
        >
          {page === 'ranked' ? (
            <RankedScreen
              key={me?.id}
              connected={connected}
              admin={Boolean(me?.admin)}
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
              onJoinTable={(where) => void onJoinRoom({ ...baseIdentity, ...where })}
              onSignIn={signIn}
              onNotify={onNotify}
              onBack={() => onPage('home')}
            />
          )}
        </Suspense>
      )}

      {page === 'home' && (
        <main className="flex-1 w-full max-w-6xl mx-auto p-3 sm:px-5 lg:p-8 flex flex-col gap-3 sm:grid sm:grid-cols-[minmax(270px,2fr)_3fr] sm:gap-5 lg:gap-8 sm:max-h-[780px] sm:my-auto">
          {/* Play: alone, with friends, or by code */}
          <section className="flex flex-col gap-3">
            <div className="flex-1 flex items-center justify-center">
              <img
                src="assets/kammelhom-logo.webp"
                alt={t('كمّلهم')}
                draggable={false}
                className="lobby-logo w-auto"
              />
            </div>

            <div className="lobby-panel shrink-0">
              <div className="lobby-weave" />
              <div className="p-3 pb-4 lg:p-5 flex flex-col gap-3 lg:gap-4">
                {activeRoomId && (
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => void onJoinRoom({ ...baseIdentity, roomId: activeRoomId })}
                    className={`${mainButton} btn-go flex-col`}
                  >
                    <span>{t('عودة للجلسة')}</span>
                    <span className="text-xs leading-none">
                      {t('لديك جلسة جارية')}
                      {!activeRoomId.startsWith('RANKED') && <span dir="ltr"> #{activeRoomId}</span>}
                    </span>
                  </button>
                )}

                {voiceChannelRoom && voiceChannelRoom.roomId !== activeRoomId && (
                  <div className="flex items-center justify-between gap-3 text-sm font-bold">
                    <span>
                      {t('جلسة القناة الصوتية (')}
                      {voiceChannelRoom.playerCount}/4)
                    </span>
                    <button
                      type="button"
                      disabled={!connected}
                      onClick={() => void handleRoomClick(voiceChannelRoom)}
                      className="btn-sand h-11 px-5 rounded-xl cursor-pointer"
                    >
                      {t('انضمام')}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  data-testid="lobby-quick-play"
                  disabled={!connected}
                  onClick={handleQuickPlay}
                  className={`${mainButton} ${activeRoomId ? 'btn-sand' : 'btn-go'}`}
                >
                  {connected ? (
                    <Play className="w-6 h-6 fill-current" />
                  ) : (
                    <LoaderCircle className="w-6 h-6 animate-spin motion-reduce:animate-none" />
                  )}
                  {t('لعب سريع')}
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ['ranked', t('تنافسي'), Trophy],
                      ['leagues', t('الدوريات'), Users],
                    ] as const
                  ).map(([to, label, Icon]) => (
                    <button
                      key={to}
                      type="button"
                      data-testid={`lobby-${to}`}
                      onClick={() => onPage(to)}
                      className="btn-sand h-12 lg:h-14 rounded-xl text-base lg:text-lg font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Icon className="w-5 h-5" />
                      {label}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleJoinByCode} className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="off"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder={t('كود الجلسة')}
                    aria-label={t('كود الجلسة')}
                    maxLength={10}
                    className="lobby-field flex-1 min-w-0 h-11 lg:h-12 rounded-xl px-3 text-base font-bold text-center"
                  />
                  <button
                    type="submit"
                    disabled={!connected || !joinCode.trim()}
                    className="btn-sand h-11 lg:h-12 px-5 rounded-xl text-sm font-bold cursor-pointer"
                  >
                    {t('دخول')}
                  </button>
                </form>
              </div>
            </div>
          </section>

          {/* Open tables */}
          <section className="lobby-panel flex-1 basis-0 min-h-[250px] sm:h-0 sm:min-h-full flex flex-col">
            <div className="lobby-weave" />
            <div className="ps-4 pe-2 py-1.5 lg:ps-5 lg:pe-3 lg:py-2.5 flex items-center justify-between shrink-0">
              <h2 className="text-base lg:text-lg font-bold">
                {t('الجلسات')}
                {rooms.length > 0 && <span className="ms-2 text-[#f0c662]">{rooms.length}</span>}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="tab-create"
                  onClick={openCreate}
                  className="btn-sand h-11 px-3.5 rounded-xl text-sm lg:text-base font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  {t('إنشاء جلسة')}
                </button>
                <button
                  type="button"
                  data-testid="tab-browse"
                  disabled={!connected}
                  onClick={onRefreshRooms}
                  className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-40"
                  aria-label={t('تحديث')}
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              </div>
            </div>

            {rooms.length > 0 && (
              <div className="px-3 pb-3 lg:px-5 grid grid-cols-5 gap-1.5 shrink-0">
                {(
                  [
                    ['all', t('الكل')],
                    ['qayd', t('حر')],
                    ['guided', t('محدود')],
                    ['open', t('عامة')],
                    ['locked', t('خاصة')],
                  ] as const
                ).map(([key, label]) => (
                  <Choice
                    key={key}
                    selected={filter === key}
                    onClick={() => setFilter(key)}
                    className="px-0"
                  >
                    {label}
                  </Choice>
                ))}
              </div>
            )}

            <div
              data-testid="sessions-list"
              className="flex-1 min-h-0 overflow-y-auto border-t border-[var(--night-400)] bg-black/15 p-2 lg:p-4 flex flex-col gap-2 lg:gap-3"
            >
              {filteredRooms.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm lg:text-base font-semibold text-[#d9c7a4]">
                  <EmptyTable />
                  {!connected
                    ? t('جاري الاتصال...')
                    : rooms.length > 0
                      ? t('لا توجد جلسات من هذا النوع')
                      : t('لا توجد جلسات حالياً')}
                </div>
              ) : (
                filteredRooms.map((room) => {
                  const isFull = room.playerCount >= 4;
                  return (
                    <div
                      key={room.roomId}
                      data-testid={`session-card-${room.roomId}`}
                      className="shrink-0 rounded-xl bg-[var(--night-500)] px-2.5 lg:px-4 py-2 lg:py-3.5 flex items-center gap-2.5 lg:gap-4"
                    >
                      <Avatar name={room.hostName} url={room.hostAvatarUrl} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-sm lg:text-base font-bold">
                          {room.hasPassword && (
                            <Lock
                              data-testid={`lock-icon-${room.roomId}`}
                              aria-label={t('خاصة')}
                              className="w-4 h-4 text-[#f0c662] shrink-0"
                            />
                          )}
                          <span className="truncate">{room.hostName}</span>
                          <span dir="ltr" className="text-xs font-semibold text-[#bba988]">
                            #{room.roomId}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2.5 text-xs font-semibold text-[#d9c7a4] whitespace-nowrap">
                          <span
                            role="img"
                            aria-label={`${room.playerCount}/4`}
                            className="flex items-center gap-1"
                          >
                            {[0, 1, 2, 3].map((i) => (
                              <span
                                key={i}
                                className={`w-2.5 h-2.5 rotate-45 border border-[#e3ac36] ${i < room.playerCount ? 'bg-[#e3ac36]' : ''}`}
                              />
                            ))}
                          </span>
                          {room.contest?.kind === 'league' && (
                            <bdi className="min-w-0 truncate text-[#f0c662]">{room.contest.name}</bdi>
                          )}
                          <span>{room.ruleMode === 'qayd' ? t('حر') : t('محدود')}</span>
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {formatTimer(room.turnTimeoutSec)}
                          </span>
                          {room.spectatorCount > 0 && (
                            <span className="flex items-center gap-1">
                              <Eye className="w-3.5 h-3.5" />
                              {room.spectatorCount}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!connected}
                        onClick={() => void handleRoomClick(room, isFull)}
                        className={`${isFull ? 'btn-night' : 'btn-sand'} h-11 px-4 rounded-xl text-sm font-bold shrink-0 cursor-pointer`}
                      >
                        {isFull ? t('مشاهدة') : t('انضمام')}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </main>
      )}

      <Suspense>
        {settingsTab && (
          <AccountSettingsModal
            tab={settingsTab}
            me={me}
            inDiscord={inDiscord}
            onReloadMe={onReloadMe}
            onReport={() => {
              setSettingsTab(null);
              setReporting(true);
            }}
            account={account}
            fallbackName={displayName}
            fallbackAvatarUrl={avatarUrl}
            onUpdatePrefs={onUpdatePrefs}
            onClose={() => setSettingsTab(null)}
          />
        )}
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
        {reporting && <ReportDialog screen={`menu/${page}`} onClose={() => setReporting(false)} />}
      </Suspense>

      {showCreate && (
        <LobbyDialog
          title={t('إنشاء جلسة')}
          testId="create-session-dialog"
          maxWidth="max-w-md"
          onClose={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleCreateSession}
            data-testid="create-session-form"
            className="flex flex-col gap-4"
          >
            <Options label={t('نوع اللعب')} className="grid-cols-2">
              <Choice
                data-testid="create-mode-qayd"
                selected={ruleMode === 'qayd'}
                onClick={() => setRuleMode('qayd')}
              >
                {t('حر')}
              </Choice>
              <Choice
                data-testid="create-mode-guided"
                selected={ruleMode === 'guided'}
                onClick={() => setRuleMode('guided')}
              >
                {t('محدود')}
              </Choice>
            </Options>

            <Options label={t('وقت الدور')} className="grid-cols-4">
              {TIMER_OPTIONS.map((opt) => (
                <Choice
                  key={opt.value}
                  data-testid={`create-timer-${opt.value}`}
                  selected={turnTimeoutSec === opt.value}
                  onClick={() => setTurnTimeoutSec(opt.value)}
                >
                  {t(opt.label)}
                </Choice>
              ))}
            </Options>

            <Options label={t('المقاعد')} className="grid-cols-2">
              <Choice selected={!soloBots} onClick={() => setSoloBots(false)}>
                <Users className="w-4 h-4" />
                {t('انتظار لاعبين')}
              </Choice>
              <Choice selected={soloBots} onClick={() => setSoloBots(true)}>
                <Bot className="w-4 h-4" />
                {t('ضد بوتات')}
              </Choice>
            </Options>

            <Options label={t('الخصوصية')} className="grid-cols-2">
              <Choice
                data-testid="create-privacy-public"
                selected={!isPrivate}
                onClick={() => {
                  setIsPrivate(false);
                  setCreatePassword('');
                }}
              >
                {t('عامة')}
              </Choice>
              <Choice
                data-testid="create-privacy-private"
                selected={isPrivate}
                onClick={() => setIsPrivate(true)}
              >
                <Lock className="w-4 h-4" />
                {t('خاصة')}
              </Choice>
              {isPrivate && (
                <input
                  type="password"
                  autoFocus
                  autoComplete="off"
                  data-testid="create-password-input"
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder={t('كلمة مرور الجلسة')}
                  aria-label={t('كلمة مرور الجلسة')}
                  maxLength={20}
                  required
                  className="lobby-field animate-fade-in col-span-2 h-11 rounded-xl px-3.5 text-base font-bold"
                />
              )}
            </Options>

            {createError && <DialogError text={createError} />}

            <button
              type="submit"
              data-testid="create-session-submit"
              disabled={!connected || (isPrivate && !createPassword.trim())}
              className="btn-go h-14 mb-1 rounded-xl font-bold text-lg shrink-0 cursor-pointer"
            >
              {t('إنشاء الجلسة')}
            </button>
          </form>
        </LobbyDialog>
      )}

      {passwordPromptRoom && (
        <LobbyDialog
          title={
            <>
              <Lock className="w-5 h-5 text-[#f0c662]" />
              <span>
                {t('جلسة خاصة #')}
                {passwordPromptRoom.roomId}
              </span>
            </>
          }
          testId="room-password-modal"
          maxWidth="max-w-xs"
          onClose={() => setPasswordPromptRoom(null)}
        >
          <form onSubmit={handleSubmitRoomPassword} className="flex flex-col gap-3">
            <input
              type="password"
              autoComplete="off"
              data-testid="join-password-input"
              value={enteredPassword}
              onChange={(e) => {
                setEnteredPassword(e.target.value);
                setPasswordError(null);
              }}
              placeholder={t('أدخل كلمة المرور')}
              aria-label={t('أدخل كلمة المرور')}
              className="lobby-field h-12 rounded-xl px-3.5 text-base font-bold"
            />
            {passwordError && <DialogError text={passwordError} />}
            <button
              type="submit"
              data-testid="join-password-submit"
              disabled={!enteredPassword.trim()}
              className="btn-go h-12 mb-1 rounded-xl text-base font-bold cursor-pointer"
            >
              {t('دخول')}
            </button>
          </form>
        </LobbyDialog>
      )}
    </div>
  );
};
