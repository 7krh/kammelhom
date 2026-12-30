import React, { useRef } from 'react';
import {
  ClientMatchView,
  Contest,
  SUIT_SYMBOLS,
  type Seat,
  type SeatPlayer,
  teamOf,
} from '@kammelhom/engine';
import {
  Flag,
  LogOut,
  MessageSquare,
  LifeBuoy,
  Settings,
  Share2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from '../Icons';
import { ChatMessage, SpectatorInfo } from '../../net/useGameSocket';
import { dir, t } from '../../i18n';
import { ChatComposer } from '../social/ChatComposer';
import { ChatList } from '../social/ChatList';
import { ChatPeople } from '../social/ChatPeople';
import { Leaving } from '../modals/Leaving';
import { useDialog } from '../modals/useDialog';
import { EmotesOnly } from './RankedTable';

interface TableTopbarProps {
  match: ClientMatchView;
  contest?: Contest;
  width: number;
  height: number;
  connected: boolean;
  muted: boolean;
  unreadChatCount: number;
  onToggleMute: () => void;
  onSettings: () => void;
  onOpenScoreboard: () => void;
  onOpenDrawer: () => void;
  onLeave: () => void;
}

/** The bar is drawn at phone size and scaled to the height it is given. */
const TOPBAR_DESIGN_HEIGHT = 178;

const TopbarButton: React.FC<{
  label: string;
  onClick: () => void;
  testId?: string;
  sound?: 'open';
  children: React.ReactNode;
}> = ({ label, onClick, testId, sound, children }) => (
  <button
    type="button"
    data-testid={testId}
    data-sound={sound}
    onClick={onClick}
    className="btn-sand relative after:absolute after:-inset-x-2 after:-inset-y-6 -mt-1.5 h-[136px] w-[138px] land:h-[146px] land:w-[190px] rounded-2xl flex flex-col items-center justify-center cursor-pointer"
  >
    {children}
    <span className="mt-1 land:mt-0 text-[max(31px,11px*var(--px)/var(--bar))] ltr:tracking-[-0.045em] land:text-[46px] font-bold leading-tight">{label}</span>
  </button>
);

/** Quick play tables have no code to share. */
const isQuick = (roomId: string) => roomId.startsWith('QUICK-');
const isReplay = (roomId: string) => roomId.startsWith('REPLAY-');

const contestName = (contest: Contest) => (contest.kind === 'ranked' ? t('تنافسي') : contest.name);

/** A new value is branded into the leather: it glows and cools. What was there when the table opened just stands there. */
const Branded: React.FC<{ value: string; className: string; code?: boolean; children: React.ReactNode }> = ({ value, className, code, children }) => {
  const first = useRef(value);
  return (
    <span key={value} data-code={code || undefined} data-new={(value !== '' && value !== first.current) || undefined} className={`branded ${className}`}>
      {children}
    </span>
  );
};

/** Table top bar: large labelled buttons either side of the score plate (tap it for النشرة). */
export const TableTopbar: React.FC<TableTopbarProps> = ({
  match,
  contest,
  width,
  height,
  connected,
  muted,
  unreadChatCount,
  onToggleMute,
  onSettings,
  onOpenScoreboard,
  onOpenDrawer,
  onLeave,
}) => {
  const myTeam = teamOf(match.viewerSeat);
  const myScore = myTeam === 'us' ? match.scoreUs : match.scoreThem;
  const oppScore = myTeam === 'us' ? match.scoreThem : match.scoreUs;

  const round = match.round;
  // Determine clear "What is Bought" status for active or tentative contract (when round exists)
  const activeMode = round
    ? round.mode ?? (round.tentativeHokmSeat !== null ? 'hokm' : null)
    : null;
  const activeSuit = round
    ? round.trumpSuit ??
      (round.tentativeHokmSeat !== null && !round.hokm2Pending // حكم ثاني has no suit until named
        ? round.tentativeHokmSuit ?? round.floorCard?.suit ?? null
        : null)
    : null;
  const scale = height / TOPBAR_DESIGN_HEIGHT;
  const longCode = match.roomId.length > 5 && !isReplay(match.roomId) && !isQuick(match.roomId);

  return (
    <header
      dir={dir()}
      data-testid="table-topbar"
      className="relative overflow-hidden"
      style={{ width, height }}
    >
      <div
        dir="ltr"
        className="absolute left-0 top-0 flex items-center justify-between px-5"
        style={{
          width: width / scale,
          height: TOPBAR_DESIGN_HEIGHT,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          ['--bar' as string]: scale,
        }}
      >
        <div dir={dir()} className="flex flex-row-reverse gap-4">
          <TopbarButton label={t('خروج')} testId="btn-leave-room" onClick={onLeave}>
            <LogOut className="h-14 w-14" />
          </TopbarButton>
          <TopbarButton label={t('الصوت')} onClick={onToggleMute}>
            {muted ? <VolumeX className="h-14 w-14" /> : <Volume2 className="h-14 w-14" />}
          </TopbarButton>
        </div>

        <button
          type="button"
          dir={dir()}
          data-testid="topbar-score-btn"
          onClick={onOpenScoreboard}
          title={t('النشرة')}
          className="flex h-[150px] w-[340px] land:w-[1140px] flex-col land:flex-row overflow-hidden rounded-[24px] border-4 border-[var(--line)] text-[var(--night-700)] cursor-pointer"
        >
          <div className="flex min-h-0 flex-1 divide-x-4 divide-[var(--line)]">
            {[
              { label: t('لنا'), score: myScore },
              { label: t('لهم'), score: oppScore },
            ].map(({ label, score }) => (
              <div
                key={label}
                className="relative flex flex-1 flex-col land:flex-row items-center justify-center pt-[8px] land:pt-0 land:gap-7 font-bold"
              >
                <span className="score-word leading-[0.97] land:leading-[28px]">{label}</span>
                <Branded value={String(score)} className="score-num text-[50px] land:text-[84px] leading-[54px]"><span className="score-ink">{score}</span></Branded>
              </div>
            ))}
          </div>
          <div className="flex h-[52px] land:h-full w-full land:w-[490px] shrink-0 items-center justify-center gap-2.5 border-t-4 land:border-t-0 land:border-s-4 border-[var(--line)] bg-[var(--night-800)] score-word land:text-[56px] font-bold text-white">
            <Branded
              value={activeMode && round ? [activeMode, activeSuit, round.ashkalUsed, round.hokm2Pending, round.doubleLevel].join() : ''}
              className="flex h-full w-full items-center justify-center gap-2.5"
              code={longCode && !contest && !(activeMode && round)}
            >
              {contest && <Trophy aria-label={contestName(contest)} className="h-[1em] w-[1em] shrink-0 text-[#ffd56b]" />}
            {activeMode && round ? (
              <span data-testid="topbar-contract-pill" data-full={(activeMode === 'hokm' && Boolean(activeSuit) && round.doubleLevel !== 1) || (round.hokm2Pending && round.doubleLevel !== 1) || undefined} className={`flex items-center text-[#ffd56b] ${round.doubleLevel === 1 ? 'gap-2' : 'gap-1'}`}>
                <span>
                  {round.ashkalUsed
                    ? t('أشكل')
                    : activeMode === 'sun'
                      ? t('صن')
                      : round.hokm2Pending
                        ? t('حكم ثاني')
                        : t('حكم')}
                </span>
                {activeMode === 'hokm' && activeSuit && (
                  <span data-suit={activeSuit} className="suit-chip score-suit">
                    {SUIT_SYMBOLS[activeSuit]}
                  </span>
                )}
                {round.doubleLevel !== 1 && (
                  <span>
                    {round.doubleLevel === 'gahwa'
                      ? t('قهوة')
                      : `×${round.doubleLevel}${
                          activeMode === 'hokm'
                            ? round.hokmOpenMode === 'closed'
                              ? ` ${t('مقفول')}`
                              : ` ${t('مفتوح')}`
                            : ''
                        }`}
                  </span>
                )}
              </span>
            ) : (
              <>
                <span
                  className={`h-3 w-3 rounded-full ${connected ? 'bg-[#eab43c]' : 'animate-pulse bg-white/40'}`}
                />
                {contest ? (
                  <bdi className="max-w-[75%] truncate">{contestName(contest)}</bdi>
                ) : (
                  <span data-long={longCode ? 'code' : match.roomId.length > 5 || undefined}>
                    {isReplay(match.roomId) ? t('إعادة الصكة') : isQuick(match.roomId) ? t('لعب سريع') : <>{t('جلسة')} <bdi>{match.roomId}</bdi></>}
                  </span>
                )}
              </>
            )}
            </Branded>
          </div>
        </button>

        <div dir={dir()} className="flex flex-row-reverse gap-4">
          <TopbarButton label={t('إعدادات')} testId="topbar-settings" sound="open" onClick={onSettings}>
            <Settings className="h-14 w-14" />
          </TopbarButton>
          <TopbarButton label={t('دردشة')} testId="phone-chat-btn" onClick={onOpenDrawer}>
            <MessageSquare className="h-14 w-14" />
            {unreadChatCount > 0 && (
              <span className="absolute -left-1 -top-1 flex h-[46px] min-w-[46px] items-center justify-center rounded-full border-4 border-[var(--line)] team-us px-2 text-[27px] font-bold">
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </TopbarButton>
        </div>
      </div>
    </header>
  );
};

interface PhoneChatSheetProps {
  open: boolean;
  roomId: string;
  chat: ChatMessage[];
  players: Record<Seat, SeatPlayer>;
  /** Absent for spectators. */
  me?: Seat;
  spectators: SpectatorInfo[];
  contest?: Contest;
  /** Emotes instead of writing, during a ranked match. */
  emotesOnly: boolean;
  onShare: () => void;
  onSendChat: (text: string) => void;
  onSendEmote: (id: string) => void;
  /** Not where somebody only looks on. */
  onSupport?: () => void;
  /** Absent when there is nobody to report. */
  onReportPlayer?: () => void;
  onClose: () => void;
}

/**
 * Native 1:1 viewport sliding Chat & Spectators Drawer (used on both Desktop and Phone,
 * rendered outside CSS-scaled ReferenceStage so typing & Arabic typography stay crisp).
 */
export const PhoneChatSheet: React.FC<PhoneChatSheetProps> = ({
  open,
  roomId,
  chat,
  players,
  me,
  spectators,
  contest,
  emotesOnly,
  onShare,
  onSendChat,
  onSendEmote,
  onSupport,
  onReportPlayer,
  onClose,
}) => {
  const dialog = useDialog(open, onClose);

  return (
    <Leaving>{open && (
    <div
      dir={dir()}
      data-testid="phone-chat-sheet"
      onClick={onClose}
      className="drawer-over animate-fade-in fixed inset-0 z-50 bg-black/60 flex justify-start"
    >
      <div
        {...dialog}
        aria-label={t('الدردشة')}
        onClick={(e) => e.stopPropagation()}
        className="safe-drawer animate-drawer w-[88vw] max-w-sm short:max-w-xl h-full bg-[var(--night-700)] border-e-3 border-[var(--line)] flex flex-col text-[var(--night-ink)] outline-none"
      >
        {/* Header */}
        <div className="shrink-0 ps-4 pe-3 py-3 short:py-1.5 bg-[var(--night-800)] flex items-center justify-between gap-2">
          <div>
            <div className="text-base font-bold text-white">{t('الدردشة')}</div>
            <div className="text-sm font-semibold">
              {contest?.kind === 'ranked' ? (
                t('تنافسي')
              ) : isQuick(roomId) ? (
                t('لعب سريع')
              ) : (
                <>
                  {t('جلسة')} <span dir="ltr">#{roomId}</span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {contest?.kind !== 'ranked' && !isQuick(roomId) && (
              <button
                type="button"
                onClick={onShare}
                className="btn-sand h-11 px-3 rounded-lg text-sm font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>{t('نسخ الكود')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-sand w-11 h-11 rounded-lg flex items-center justify-center cursor-pointer"
              aria-label={t('إغلاق الدردشة')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="shrink-0 short:flex short:overflow-x-auto short:border-b-2 border-[var(--line)]">
        <div className="shrink-0 px-2 flex border-b-2 short:border-b-0 border-[var(--line)] text-sm font-bold">
          {onSupport && (
            <button
              type="button"
              data-testid="table-support"
              onClick={onSupport}
              className="lobby-quiet min-h-11 px-2 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <LifeBuoy className="w-4 h-4 shrink-0" />
              {t('الدعم')}
            </button>
          )}
          {onReportPlayer && (
            <button
              type="button"
              data-testid="table-report-player"
              onClick={onReportPlayer}
              className="lobby-quiet min-h-11 px-2 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Flag className="w-4 h-4 shrink-0" />
              {t('بلاغ عن لاعب')}
            </button>
          )}
        </div>

        <ChatPeople players={players} spectators={spectators} me={me} />
        </div>
        <ChatList chat={chat} players={players} spectators={spectators} me={me} />
        {emotesOnly ? (
          <EmotesOnly onSend={onSendEmote} />
        ) : (
          <ChatComposer onSendChat={onSendChat} onSendEmote={me === undefined ? undefined : onSendEmote} />
        )}
      </div>
    </div>
    )}</Leaving>
  );
};
