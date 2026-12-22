import React, { useMemo, useState } from 'react';
import { MatchSettings } from '@kammelhom/engine';
import {
  Bot,
  Clock,
  Eye,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { soundEngine } from '../../audio/sounds';
import {
  JoinParams,
  PublicRoomSummary,
  UserAccount,
  UserPreferences,
} from '../../net/useGameSocket';
import { AccountSettingsModal } from './AccountSettingsModal';
import { dir, setLang, t, useLang } from '../../i18n';

interface LobbyScreenProps {
  connected: boolean;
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

type LobbyTab = 'browse' | 'create';
type RoomFilter = 'all' | 'qayd' | 'guided' | 'open' | 'locked';

const TIMER_OPTIONS: Array<{ value: 0 | 10 | 15 | 30; label: string }> = [
  { value: 10, label: '10ث' },
  { value: 15, label: '15ث' },
  { value: 30, label: '30ث' },
  { value: 0, label: 'مفتوح' },
];

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  connected,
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
  const [tab, setTab] = useState<LobbyTab>('browse');
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [joinCode, setJoinCode] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [muted, setMuted] = useState(soundEngine.muted);

  // Create session form state (clean, zero over-explaining, no deck cut!)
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

  const displayName = t(account?.displayName || discordName || 'لاعب');
  const avatarUrl = account?.avatarUrl || discordAvatarUrl;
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

  const handleCreateSession = (e: React.FormEvent) => {
    e.preventDefault();
    const settings: Partial<MatchSettings> = {
      ruleMode,
      turnTimeoutSec,
      enableDeckCut: false,
      targetScore: 152,
    };
    void onJoinRoom({
      ...baseIdentity,
      soloBots,
      isPrivate,
      password: isPrivate ? createPassword.trim() : undefined,
      settings,
    });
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
      setPasswordError(res.error || t('كلمة المرور غير صحيحة'));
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
      className="kammelhom-lobby-bg min-h-screen w-screen flex flex-col items-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-2xl flex flex-col gap-3.5 my-auto">
        {/* Top Account & Utility Bar */}
        <header
          className="rounded-2xl border-2 border-[#c9973a] px-3.5 py-2.5 flex items-center justify-between gap-3 shadow-lg"
          style={{
            background: 'linear-gradient(180deg, var(--night-500) 0%, var(--night-600) 100%)',
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full border-2 border-[#e5c998] bg-[var(--night-900)] overflow-hidden shrink-0 flex items-center justify-center shadow">
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-lg font-bold text-[#f3dfb9]">
                  {displayName.slice(0, 1)}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-bold text-white truncate">
                {displayName}
              </div>
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[#e6d3b3]">
                <span
                  className={`w-2 h-2 rounded-full ${connected ? 'bg-lime-400' : 'bg-amber-300 animate-pulse'}`}
                />
                <span>{connected ? t('متصل') : t('جاري الاتصال...')}</span>
                {account && account.stats.played > 0 && (
                  <span className="text-emerald-300">{t('• فوز')} {account.stats.wins}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/assets/kammelhom-logo.webp"
              loading="lazy"
              alt={t('كمّلهم')}
              draggable={false}
              className="hidden sm:block h-10 w-auto object-contain ml-1"
            />
            <button
              type="button"
              data-testid="lobby-language-btn"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              lang={lang === 'ar' ? 'en' : 'ar'}
              className="btn-sand px-3 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
            >
              {lang === 'ar' ? 'English' : 'العربية'}
            </button>
            <button
              type="button"
              data-testid="lobby-settings-btn" aria-label={t('الإعدادات')}
              onClick={() => setShowSettings(true)}
              className="btn-sand px-3 py-2 rounded-xl flex items-center gap-1.5 text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">{t('الإعدادات')}</span>
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="btn-sand w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer"
              aria-label={t('الصوت')}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Contextual Smart Banners (only rendered when applicable) */}
        {activeRoomId && (
          <div className="animate-fade-in rounded-2xl bg-[var(--night-800)] border-2 border-amber-400/80 px-4 py-3 flex items-center justify-between gap-3 shadow-lg">
            <div className="text-sm font-bold text-amber-200">
              {t('لديك جلسة جارية')} <span dir="ltr">#{activeRoomId}</span>
            </div>
            <button
              type="button"
              onClick={() => void onJoinRoom({ ...baseIdentity, roomId: activeRoomId })}
              className="btn-go px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold text-white cursor-pointer"
            >
              {t('عودة للجلسة')}
            </button>
          </div>
        )}

        {voiceChannelRoom && voiceChannelRoom.roomId !== activeRoomId && (
          <div className="animate-fade-in rounded-2xl bg-[var(--night-800)] border-2 border-emerald-400/70 px-4 py-3 flex items-center justify-between gap-3 shadow-lg">
            <div className="text-sm font-bold text-emerald-200">
              {t('جلسة القناة الصوتية (')}{voiceChannelRoom.playerCount}/4)
            </div>
            <button
              type="button"
              onClick={() => void handleRoomClick(voiceChannelRoom)}
              className="btn-go px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold text-white cursor-pointer"
            >
              {t('انضمام')}
            </button>
          </div>
        )}

        {/* Main Hub Card */}
        <main
          className="rounded-[26px] border-2 border-[#c9973a] shadow-[0_20px_55px_rgba(64,42,16,0.4)] overflow-hidden"
          style={{
            background: 'linear-gradient(180deg, var(--night-500) 0%, var(--night-700) 100%)',
          }}
        >
          {/* Navigation Tabs + 1-Tap Quick Play */}
          <div className="p-3 sm:p-4 bg-black/20 border-b border-white/15 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="tab-browse"
                onClick={() => {
                  setTab('browse');
                  onRefreshRooms();
                }}
                className={[
                  'px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition cursor-pointer',
                  tab === 'browse'
                    ? 'bg-[#f7ead1] text-slate-900 shadow'
                    : 'bg-black/25 text-[#f0dec0] hover:bg-black/35',
                ].join(' ')}
              >
                <Users className="w-4 h-4" />
                <span>{t('الجلسات')}</span>
                <span
                  className={[
                    'text-xs px-1.5 py-0.5 rounded-md',
                    tab === 'browse' ? 'bg-amber-900/15 text-slate-800' : 'bg-white/10',
                  ].join(' ')}
                >
                  {rooms.length}
                </span>
              </button>

              <button
                type="button"
                data-testid="tab-create"
                onClick={() => setTab('create')}
                className={[
                  'px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition cursor-pointer',
                  tab === 'create'
                    ? 'bg-[#f7ead1] text-slate-900 shadow'
                    : 'bg-black/25 text-[#f0dec0] hover:bg-black/35',
                ].join(' ')}
              >
                <Plus className="w-4 h-4" />
                <span>{t('إنشاء جلسة')}</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="lobby-quick-play"
              disabled={!connected}
              onClick={handleQuickPlay}
              className="btn-go px-4 py-2 rounded-xl text-white text-sm font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{t('لعب سريع')}</span>
            </button>
          </div>

          {/* TAB 1: Open & Locked Sessions Browser */}
          {tab === 'browse' && (
            <div className="animate-fade-in p-3.5 sm:p-4 flex flex-col gap-3">
              {/* Filter Bar + Direct Code Input */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      ['all', t('الكل')],
                      ['qayd', t('حر')],
                      ['guided', t('محدود')],
                      ['open', t('عامة')],
                      ['locked', t('خاصة')],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={[
                        'px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer',
                        filter === key
                          ? 'bg-[#f7ead1] text-slate-900'
                          : 'bg-black/25 text-[#ebd8b7] hover:bg-black/35',
                      ].join(' ')}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={onRefreshRooms}
                    className="w-7 h-7 rounded-lg bg-black/25 hover:bg-black/40 text-[#ebd8b7] flex items-center justify-center cursor-pointer"
                    aria-label={t('تحديث')}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <form onSubmit={handleJoinByCode} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    dir="ltr"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder={t('كود الجلسة')}
                    maxLength={10}
                    className="w-28 rounded-lg bg-[var(--night-900)]/90 border border-white/15 focus:border-amber-300 outline-none px-2.5 py-1.5 text-xs font-bold text-center text-white"
                  />
                  <button
                    type="submit"
                    disabled={!connected || !joinCode.trim()}
                    className="btn-sand px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-45 cursor-pointer"
                  >
                    {t('دخول')}
                  </button>
                </form>
              </div>

              {/* Sessions List */}
              <div
                data-testid="sessions-list"
                className="min-h-[240px] max-h-[380px] overflow-y-auto rounded-2xl bg-[var(--night-900)]/80 border border-white/10 p-2.5 flex flex-col gap-2"
              >
                {filteredRooms.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center gap-3 py-10 text-center">
                    <div className="text-sm font-semibold text-slate-300">
                      {t('لا توجد جلسات حالياً')}
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('create')}
                      className="btn-sand px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {t('إنشاء جلسة جديدة')}
                    </button>
                  </div>
                ) : (
                  filteredRooms.map((room) => {
                    const isFull = room.playerCount >= 4;
                    return (
                      <div
                        key={room.roomId}
                        data-testid={`session-card-${room.roomId}`}
                        className="rounded-xl bg-[var(--night-500)] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3 transition hover:border-amber-300/50"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-[var(--night-900)] border border-white/20 overflow-hidden shrink-0 flex items-center justify-center">
                            {room.hostAvatarUrl ? (
                              <img
                                src={room.hostAvatarUrl}
                                alt={room.hostName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-sm font-bold text-amber-200">
                                {room.hostName.slice(0, 1)}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {room.hasPassword && (
                                <Lock
                                  data-testid={`lock-icon-${room.roomId}`}
                                  className="w-3.5 h-3.5 text-amber-300 shrink-0"
                                />
                              )}
                              <span className="text-sm font-bold text-white truncate">
                                {room.hostName}
                              </span>
                              <span
                                dir="ltr"
                                className="text-xs font-semibold text-slate-300 bg-black/30 px-1.5 py-0.5 rounded"
                              >
                                #{room.roomId}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-2 text-[11px] font-semibold text-slate-300">
                              <span className="px-1.5 py-0.5 rounded bg-black/25 text-amber-200">
                                {room.ruleMode === 'qayd' ? t('حر') : t('محدود')}
                              </span>
                              <span className="flex items-center gap-0.5">
                                <Clock className="w-3 h-3" />
                                {formatTimer(room.turnTimeoutSec)}
                              </span>
                              <span>{room.playerCount}/4</span>
                              {room.spectatorCount > 0 && (
                                <span className="flex items-center gap-0.5 text-slate-400">
                                  <Eye className="w-3 h-3" />
                                  {room.spectatorCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={!connected}
                          onClick={() => void handleRoomClick(room, isFull)}
                          className={[
                            'px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-45',
                            isFull ? 'btn-night text-slate-100' : 'btn-sand',
                          ].join(' ')}
                        >
                          {isFull ? t('مشاهدة') : t('انضمام')}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Create Session (Compact, Zero Over-Explaining) */}
          {tab === 'create' && (
            <form
              onSubmit={handleCreateSession}
              data-testid="create-session-form"
              className="animate-fade-in p-4 flex flex-col gap-4"
            >
              {/* Rule Mode */}
              <div>
                <div className="text-xs font-bold text-[#f5dfb8] mb-1.5">{t('نوع اللعب')}</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="create-mode-qayd"
                    onClick={() => setRuleMode('qayd')}
                    className={[
                      'py-2.5 rounded-xl border text-sm font-bold transition cursor-pointer',
                      ruleMode === 'qayd'
                        ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                        : 'bg-black/25 border-white/15 text-[#f0dec0]',
                    ].join(' ')}
                  >
                    {t('حر')}
                  </button>
                  <button
                    type="button"
                    data-testid="create-mode-guided"
                    onClick={() => setRuleMode('guided')}
                    className={[
                      'py-2.5 rounded-xl border text-sm font-bold transition cursor-pointer',
                      ruleMode === 'guided'
                        ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                        : 'bg-black/25 border-white/15 text-[#f0dec0]',
                    ].join(' ')}
                  >
                    {t('محدود')}
                  </button>
                </div>
              </div>

              {/* Turn Timer */}
              <div>
                <div className="text-xs font-bold text-[#f5dfb8] mb-1.5">{t('وقت الدور')}</div>
                <div className="grid grid-cols-4 gap-2">
                  {TIMER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`create-timer-${opt.value}`}
                      onClick={() => setTurnTimeoutSec(opt.value)}
                      className={[
                        'py-2.5 rounded-xl border text-sm font-bold transition cursor-pointer',
                        turnTimeoutSec === opt.value
                          ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                          : 'bg-black/25 border-white/15 text-[#f0dec0]',
                      ].join(' ')}
                    >
                      {t(opt.label)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Privacy (Public vs Locked Private with PIN) */}
              <div>
                <div className="text-xs font-bold text-[#f5dfb8] mb-1.5">{t('الخصوصية')}</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="create-privacy-public"
                    onClick={() => {
                      setIsPrivate(false);
                      setCreatePassword('');
                    }}
                    className={[
                      'py-2.5 rounded-xl border text-sm font-bold transition cursor-pointer',
                      !isPrivate
                        ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                        : 'bg-black/25 border-white/15 text-[#f0dec0]',
                    ].join(' ')}
                  >
                    {t('عامة')}
                  </button>
                  <button
                    type="button"
                    data-testid="create-privacy-private"
                    onClick={() => setIsPrivate(true)}
                    className={[
                      'py-2.5 rounded-xl border text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer',
                      isPrivate
                        ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                        : 'bg-black/25 border-white/15 text-[#f0dec0]',
                    ].join(' ')}
                  >
                    <Lock className="w-4 h-4" />
                    <span>{t('خاصة')}</span>
                  </button>
                </div>

                {isPrivate && (
                  <input
                    type="password"
                    data-testid="create-password-input"
                    value={createPassword}
                    onChange={(e) => setCreatePassword(e.target.value)}
                    placeholder={t('كلمة مرور الجلسة')}
                    maxLength={20}
                    required
                    className="animate-fade-in mt-2 w-full rounded-xl bg-[var(--night-900)]/90 border border-amber-300/60 focus:border-amber-300 outline-none px-3.5 py-2.5 text-sm font-bold text-white"
                  />
                )}
              </div>

              {/* Start Mode */}
              <div>
                <div className="text-xs font-bold text-[#f5dfb8] mb-1.5">{t('المقاعد')}</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSoloBots(false)}
                    className={[
                      'py-2.5 rounded-xl border text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer',
                      !soloBots
                        ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                        : 'bg-black/25 border-white/15 text-[#f0dec0]',
                    ].join(' ')}
                  >
                    <Users className="w-4 h-4" />
                    <span>{t('انتظار لاعبين')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoloBots(true)}
                    className={[
                      'py-2.5 rounded-xl border text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer',
                      soloBots
                        ? 'bg-[#f7ead1] border-amber-400 text-slate-900 shadow'
                        : 'bg-black/25 border-white/15 text-[#f0dec0]',
                    ].join(' ')}
                  >
                    <Bot className="w-4 h-4" />
                    <span>{t('ضد بوتات')}</span>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                data-testid="create-session-submit"
                disabled={!connected || (isPrivate && !createPassword.trim())}
                className="btn-go w-full py-3 rounded-2xl text-white font-bold text-base disabled:opacity-50 cursor-pointer"
              >
                {t('إنشاء الجلسة')}
              </button>
            </form>
          )}
        </main>
      </div>

      {/* Account & Voice Settings Modal */}
      <AccountSettingsModal
        open={showSettings}
        account={account}
        fallbackName={displayName}
        fallbackAvatarUrl={avatarUrl}
        onUpdatePrefs={onUpdatePrefs}
        onClose={() => setShowSettings(false)}
      />

      {/* Password Prompt Modal for Locked Private Sessions */}
      {passwordPromptRoom && (
        <div
          dir={dir()}
          data-testid="room-password-modal"
          onClick={() => setPasswordPromptRoom(null)}
          className="animate-fade-in fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmitRoomPassword}
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-in w-full max-w-xs rounded-2xl border-2 border-[#c9973a] p-5 shadow-2xl flex flex-col gap-3"
            style={{
              background: 'linear-gradient(180deg, var(--night-500) 0%, var(--night-700) 100%)',
            }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-bold text-white">
                <Lock className="w-4 h-4 text-amber-300" />
                <span>{t('جلسة خاصة #')}{passwordPromptRoom.roomId}</span>
              </div>
              <button
                type="button"
                onClick={() => setPasswordPromptRoom(null)}
                className="w-8 h-8 rounded-lg bg-black/30 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="password"
              autoFocus
              data-testid="join-password-input"
              value={enteredPassword}
              onChange={(e) => {
                setEnteredPassword(e.target.value);
                setPasswordError(null);
              }}
              placeholder={t('أدخل كلمة المرور')}
              className="w-full rounded-xl bg-[var(--night-900)] border border-white/20 focus:border-amber-300 outline-none px-3.5 py-2.5 text-sm font-bold text-white"
            />
            {passwordError && (
              <div className="text-xs font-bold text-rose-300">{passwordError}</div>
            )}
            <button
              type="submit"
              data-testid="join-password-submit"
              disabled={!enteredPassword.trim()}
              className="btn-go w-full py-2.5 rounded-xl text-white text-sm font-bold disabled:opacity-45 cursor-pointer"
            >
              {t('دخول')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
