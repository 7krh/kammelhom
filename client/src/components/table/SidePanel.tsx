import React, { useEffect, useRef, useState } from 'react';
import {
  ClientMatchView,
  Contest,
  SUIT_SYMBOLS,
  teamOf,
} from '@kammelhom/engine';
import {
  ArrowUp,
  Flag,
  LogOut,
  MessageSquare,
  MessageSquareWarning,
  Share2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ChatMessage, SpectatorInfo } from '../../net/useGameSocket';
import { dir, t } from '../../i18n';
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
  onReport: () => void;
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
  children: React.ReactNode;
}> = ({ label, onClick, testId, children }) => (
  <button
    type="button"
    data-testid={testId}
    onClick={onClick}
    className="btn-sand relative -mt-1.5 h-[136px] w-[138px] land:h-[146px] land:w-[190px] rounded-2xl flex flex-col items-center justify-center cursor-pointer"
  >
    {children}
    <span className="mt-1 land:mt-0 text-[28px] land:text-[46px] font-bold leading-tight">{label}</span>
  </button>
);

/** Quick play tables have no code to share. */
const isQuick = (roomId: string) => roomId.startsWith('QUICK-');

const contestName = (contest: Contest) => (contest.kind === 'ranked' ? t('تنافسي') : contest.name);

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
  onReport,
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
  const isRedSuit = activeSuit === 'hearts' || activeSuit === 'diamonds';
  const scale = height / TOPBAR_DESIGN_HEIGHT;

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
              { label: t('لنا'), score: myScore, face: 'team-us' },
              { label: t('لهم'), score: oppScore, face: 'bg-[#f8ebcf]' },
            ].map(({ label, score, face }) => (
              <div
                key={label}
                className={`flex flex-1 flex-col land:flex-row items-center justify-center land:gap-7 font-bold ${face}`}
              >
                <span className="text-[25px] land:text-[52px] leading-[28px]">{label}</span>
                <span className="text-[50px] land:text-[84px] leading-[54px]">{score}</span>
              </div>
            ))}
          </div>
          <div className="flex h-[52px] land:h-full w-full land:w-[490px] shrink-0 items-center justify-center gap-2.5 border-t-4 land:border-t-0 land:border-s-4 border-[var(--line)] bg-[var(--night-800)] text-[29px] land:text-[56px] font-bold text-white">
            {contest && <Trophy aria-label={contestName(contest)} className="h-[1em] w-[1em] shrink-0 text-[#ffd56b]" />}
            {activeMode && round ? (
              <span data-testid="topbar-contract-pill" className="flex items-center gap-2 text-[#ffd56b]">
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
                  <span className={isRedSuit ? 'text-[#ff6b6b]' : 'text-white'}>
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
                  <span>
                    {isQuick(match.roomId) ? t('لعب سريع') : <>{t('جلسة')} <bdi>{match.roomId}</bdi></>}
                  </span>
                )}
              </>
            )}
          </div>
        </button>

        <div dir={dir()} className="flex flex-row-reverse gap-4">
          <TopbarButton label={t('بلاغ')} testId="topbar-report" onClick={onReport}>
            <MessageSquareWarning className="h-14 w-14" />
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
  spectators: SpectatorInfo[];
  contest?: Contest;
  /** Emotes instead of writing, during a ranked match. */
  emotesOnly: boolean;
  onShare: () => void;
  onSendChat: (text: string) => void;
  onSendEmote: (text: string) => void;
  onReportProblem: () => void;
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
  spectators,
  contest,
  emotesOnly,
  onShare,
  onSendChat,
  onSendEmote,
  onReportProblem,
  onReportPlayer,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const dialog = useDialog(open, onClose);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, chat.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean) return;
    onSendChat(clean);
    setInput('');
  };

  return (
    <Leaving>{open && (
    <div
      dir={dir()}
      data-testid="phone-chat-sheet"
      onClick={onClose}
      className="animate-fade-in fixed inset-0 z-50 bg-black/60 flex justify-start"
    >
      <div
        {...dialog}
        aria-label={t('الدردشة')}
        onClick={(e) => e.stopPropagation()}
        className="animate-drawer w-[86vw] max-w-sm h-full bg-[var(--night-700)] border-e-3 border-[var(--line)] flex flex-col text-[var(--night-ink)] outline-none"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Header */}
        <div className="ps-4 pe-3 py-3 bg-[var(--night-800)] flex items-center justify-between gap-2">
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

        <div className="px-2 flex border-b-2 border-[var(--line)] text-sm font-bold">
          <button
            type="button"
            data-testid="table-report"
            onClick={onReportProblem}
            className="lobby-quiet min-h-11 px-2 rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <MessageSquareWarning className="w-4 h-4 shrink-0" />
            {t('بلاغ أو اقتراح')}
          </button>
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

        {/* Spectators strip if any */}
        {spectators.length > 0 && (
          <div className="px-4 py-2 bg-black/20 flex items-center gap-2 overflow-x-auto text-sm font-semibold">
            <span className="shrink-0">{t('المشاهدون:')}</span>
            {spectators.map((sp) => (
              <span key={sp.id} className="bg-black/30 rounded-full px-2.5 py-0.5 shrink-0">
                {sp.name}
              </span>
            ))}
          </div>
        )}

        {/* Messages */}
        <div
          ref={listRef}
          data-testid="phone-chat-list"
          className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-2 text-base"
        >
          {chat.length === 0 ? (
            <div className="text-center my-auto text-base font-semibold">
              {t('لا توجد رسائل بعد')}
            </div>
          ) : (
            chat.map((m) => (
              <div
                key={m.id}
                dir={m.isSystem ? undefined : 'auto'}
                className={
                  m.isSystem
                    ? 'animate-fade-in text-sm text-center opacity-80 py-1 px-3'
                    : 'animate-fade-in bg-[var(--night-500)] border-2 border-[var(--line)] rounded-xl px-3.5 py-2 leading-relaxed break-words'
                }
              >
                {!m.isSystem && (
                  <span className="font-bold text-[#ffd56b] me-1.5">{m.seat === undefined ? t(m.senderName) : m.senderName}:</span>
                )}
                <span>{m.isSystem ? t(m.text) : m.text}</span>
              </div>
            ))
          )}
        </div>

        {/* Input */}
        {emotesOnly ? (
          <EmotesOnly onSend={onSendEmote} />
        ) : (
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-[var(--night-800)] flex items-center gap-2"
          >
            <input
              type="text"
              data-testid="phone-chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('اكتب رسالتك...')}
              maxLength={140}
              className="flex-1 min-w-0 h-11 rounded-xl bg-[var(--night-900)] border-2 border-[var(--line)] focus:border-[#eab43c] outline-none px-3 text-base text-white placeholder:text-[#a8967a] select-text"
            />
            <button
              type="submit"
              data-testid="phone-chat-send"
              disabled={!input.trim()}
              className="btn-gold w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
              aria-label={t('إرسال')}
            >
              <ArrowUp className="w-5 h-5" />
            </button>
          </form>
        )}
      </div>
    </div>
    )}</Leaving>
  );
};
