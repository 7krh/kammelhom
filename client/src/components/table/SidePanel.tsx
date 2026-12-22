import React, { useEffect, useRef, useState } from 'react';
import {
  ClientMatchView,
  SUIT_SYMBOLS,
  teamOf,
} from '@kammelhom/engine';
import {
  ArrowUp,
  LogOut,
  MessageSquare,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ChatMessage, SpectatorInfo } from '../../net/useGameSocket';
import { dir, t } from '../../i18n';

interface TableTopbarProps {
  match: ClientMatchView;
  width: number;
  height: number;
  connected: boolean;
  muted: boolean;
  unreadChatCount: number;
  onToggleMute: () => void;
  onShare: () => void;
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
    className="btn-sand relative -mt-1.5 h-[136px] w-[138px] rounded-2xl flex flex-col items-center justify-center cursor-pointer"
  >
    {children}
    <span className="mt-1 text-[28px] font-bold leading-tight">{label}</span>
  </button>
);

/** Table top bar: large labelled buttons either side of the score plate (tap it for النشرة). */
export const TableTopbar: React.FC<TableTopbarProps> = ({
  match,
  width,
  height,
  connected,
  muted,
  unreadChatCount,
  onToggleMute,
  onShare,
  onOpenScoreboard,
  onOpenDrawer,
  onLeave,
}) => {
  const myTeam = teamOf(match.viewerSeat);
  const myScore = myTeam === 'us' ? match.scoreUs : match.scoreThem;
  const oppScore = myTeam === 'us' ? match.scoreThem : match.scoreUs;

  const round = match.round;
  // Determine clear "What is Bought" status for active or tentative contract (strictly when round exists)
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
          className="flex h-[150px] w-[340px] flex-col overflow-hidden rounded-[24px] bg-gradient-to-b from-[#f8eed8] to-[#e9d6b0] text-[var(--night-700)] shadow-[0_5px_12px_rgba(0,0,0,0.35)] cursor-pointer"
        >
          <div className="flex flex-1 items-center justify-around px-2">
            {[
              [t('لنا'), myScore],
              [t('لهم'), oppScore],
            ].map(([label, score]) => (
              <div key={label} className="w-[142px] text-center">
                <div className="text-[26px] font-bold leading-[34px]">{label}</div>
                <div className="rounded-full bg-[var(--night-600)] text-[38px] font-bold leading-[48px] text-white">
                  {score}
                </div>
              </div>
            ))}
          </div>
          <div className="flex h-[50px] w-full items-center justify-center gap-2.5 bg-[var(--night-600)] text-[27px] font-bold text-white">
            {activeMode && round ? (
              <span data-testid="topbar-contract-pill" className="flex items-center gap-2 text-[#ffe63b]">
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
                  <span className="text-orange-300">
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
                  className={`h-3 w-3 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`}
                />
                <span>
                  {t('جلسة')} <bdi>{match.roomId}</bdi>
                </span>
              </>
            )}
          </div>
        </button>

        <div dir={dir()} className="flex flex-row-reverse gap-4">
          <TopbarButton label={t('مشاركة')} onClick={onShare}>
            <Share2 className="h-14 w-14" />
          </TopbarButton>
          <TopbarButton label={t('دردشة')} testId="phone-chat-btn" onClick={onOpenDrawer}>
            <MessageSquare className="h-14 w-14" />
            {unreadChatCount > 0 && (
              <span className="absolute -left-1 -top-1 flex h-[40px] min-w-[40px] items-center justify-center rounded-full bg-rose-500 px-2 text-[24px] font-bold text-white shadow">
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
  onShare: () => void;
  onSendChat: (text: string) => void;
  onClose: () => void;
}

/**
 * Native 1:1 viewport sliding Chat & Spectators Drawer (used on BOTH Desktop and Phone,
 * rendered OUTSIDE CSS-scaled ReferenceStage so typing & Arabic typography stay crisp).
 */
export const PhoneChatSheet: React.FC<PhoneChatSheetProps> = ({
  open,
  roomId,
  chat,
  spectators,
  onShare,
  onSendChat,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, chat.length]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean) return;
    onSendChat(clean);
    setInput('');
  };

  return (
    <div
      dir={dir()}
      data-testid="phone-chat-sheet"
      onClick={onClose}
      className="animate-fade-in fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex justify-start"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-drawer-rtl w-[86vw] max-w-sm h-full bg-[#3a3c3f] border-l border-white/15 shadow-2xl flex flex-col text-white"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#2d2f32] border-b border-white/10 flex items-center justify-between gap-2">
          <div>
            <div className="text-base font-bold text-white">{t('الدردشة')}</div>
            <div className="text-xs font-semibold text-amber-200">
              {t('جلسة')} <span dir="ltr">#{roomId}</span>
              {spectators.length > 0 && ` · ${t('مشاهدون')}: ${spectators.length}`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onShare}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{t('نسخ الكود')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-black/30 flex items-center justify-center cursor-pointer"
              aria-label={t('إغلاق الدردشة')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Spectators strip if any */}
        {spectators.length > 0 && (
          <div className="px-4 py-2 bg-black/20 border-b border-white/10 flex items-center gap-2 overflow-x-auto text-xs font-semibold text-slate-200">
            <span className="text-slate-400 shrink-0">{t('المشاهدون:')}</span>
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
          className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-2 text-sm"
        >
          {chat.length === 0 ? (
            <div className="text-center text-slate-400 my-auto text-sm font-semibold">
              {t('لا توجد رسائل بعد')}
            </div>
          ) : (
            chat.map((m) => (
              <div
                key={m.id}
                className={
                  m.isSystem
                    ? 'animate-fade-in text-xs text-amber-300/90 text-center bg-black/25 rounded-xl py-1.5 px-3'
                    : 'animate-fade-in bg-black/30 rounded-xl px-3.5 py-2 text-slate-100 leading-relaxed break-words'
                }
              >
                {!m.isSystem && (
                  <span className="font-bold text-amber-300 ml-1.5">{m.seat === undefined ? t(m.senderName) : m.senderName}:</span>
                )}
                <span>{m.isSystem ? t(m.text) : m.text}</span>
              </div>
            ))
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={handleSubmit}
          className="p-3 bg-[#2b2d2f] border-t border-white/10 flex items-center gap-2"
        >
          <input
            type="text"
            data-testid="phone-chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('اكتب رسالتك...')}
            maxLength={140}
            className="flex-1 rounded-xl bg-black/35 border border-white/15 focus:border-amber-300 outline-none px-3 py-2 text-sm text-white placeholder:text-slate-400 select-text"
          />
          <button
            type="submit"
            data-testid="phone-chat-send"
            disabled={!input.trim()}
            className="w-10 h-10 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-slate-600 text-slate-950 disabled:text-slate-300 flex items-center justify-center transition cursor-pointer shrink-0"
            aria-label={t('إرسال')}
          >
            <ArrowUp className="w-5 h-5" />
          </button>
        </form>
      </div>
    </div>
  );
};
