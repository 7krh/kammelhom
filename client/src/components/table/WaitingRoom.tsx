import React, { useEffect, useState } from 'react';
import type { ClientMatchView, MatchSettings, Seat, SeatPlayer } from '@kammelhom/engine';
import {
  Bot,
  Copy,
  Crown,
  Link,
  LogOut,
  MessageSquare,
  Settings,
  Play,
  Plus,
  Share2,
  Volume2,
  VolumeX,
} from '../Icons';
import type { RoomMeta } from '../../net/useGameSocket';
import { useCalm } from '../../animations/useMotion';
import { Rug } from './Rug';
import { roomUrl } from '../cards/cardAssets';
import { dir, levelName, nameOf, t } from '../../i18n';
import { Avatar, LobbyDialog, RuleOptions, useArt } from '../lobby/LobbyParts';
import { Spinner } from '../lobby/OnlineParts';
import { Said } from '../social/Said';
import type { Said as SaidNow, SaidBySeat } from '../social/useSocial';

interface WaitingRoomProps {
  match: ClientMatchView;
  meta: RoomMeta;
  connected: boolean;
  /** Inside Discord there are no links to a table. */
  inDiscord: boolean;
  muted: boolean;
  unreadChatCount: number;
  said: SaidBySeat;
  onToggleMute: () => void;
  onOpenChat: () => void;
  onSettings?: () => void;
  onLeave: () => void;
  onNotify: (text: string) => void;
  onUpdateSettings: (settings: Partial<MatchSettings>) => void;
  onSetSeat: (seat: Seat, to: 'open' | 'bot') => Promise<{ ok: boolean }>;
  onSwitchSeat: (seat: Seat) => void;
  onStart: () => void;
}

/** Where each seat goes, counted from the player's own: the same places as in the match. */
const PLACES = [
  'col-start-2 row-start-3',
  'col-start-3 row-start-2',
  'col-start-2 row-start-1',
  'col-start-1 row-start-2',
];

const SeatCard: React.FC<{
  player: SeatPlayer;
  place: number;
  note?: string;
  isHost: boolean;
  /** What pressing the seat does. Absent when it does nothing for this player. */
  action?: string;
  said?: SaidNow;
  onPress: () => void;
}> = ({ player, place, note, isHost, action, said, onPress }) => {
  const kind = player.open ? 'open' : player.isBot ? 'bot' : 'person';
  const name = player.open ? t('فاضي') : nameOf(player);
  const who = kind + name;
  // Whose cushion lies here, and the one that was just taken away
  const [seat, setSeat] = useState<{ who: string; kind: string; moved?: boolean; left?: string }>({ who, kind });
  if (seat.who !== who) setSeat({ who, kind, moved: true, left: seat.kind === 'open' ? undefined : seat.kind });
  const content = (
    <>
      <i className="seat-mat" aria-hidden="true"><b className="seat-piece" /></i>
      {seat.left && <i key={`left-${who}`} className="seat-cushion" data-kind={seat.left} data-leaving aria-hidden="true"><b className="seat-piece" /></i>}
      {kind !== 'open' && (
        <i key={who} className="seat-cushion" data-kind={kind} data-new={seat.moved} aria-hidden="true">
          {seat.moved && <b className="seat-dust" />}
          <b className="seat-piece" />
        </i>
      )}
      <span key={`face-${who}`} data-new={seat.moved} className="room-face animate-pop-in">
        {kind !== 'open' && (kind === 'person' || player.avatarUrl) ? (
          <Avatar name={name} url={player.avatarUrl} className="w-10 h-10 lg:w-14 lg:h-14 text-lg lg:text-2xl" />
        ) : (
          <span className="room-seat-icon w-10 h-10 lg:w-14 lg:h-14 rounded-full flex items-center justify-center">
            {kind === 'open' ? <Plus className="w-6 h-6" /> : <Bot className="w-6 h-6 lg:w-8 lg:h-8" />}
          </span>
        )}
      </span>
      <span key={`name-${who}`} data-new={seat.moved} className="seat-text max-w-full flex items-center gap-1 text-sm lg:text-base font-bold leading-tight">
        {isHost && <Crown role="img" aria-label={t('صاحب الجلسة')} className="w-4 h-4 shrink-0 text-[#8a5a08]" />}
        <bdi className="truncate">{name}</bdi>
      </span>
      {kind === 'bot' && player.level && (
        <span key={`level-${who}`} data-new={seat.moved} className="seat-text flex items-center gap-1 text-xs lg:text-sm leading-tight font-semibold">
          <Bot role="img" aria-label={t('كمبيوتر')} className="w-4 h-4" />
          {levelName(player.level)}
        </span>
      )}
      {kind === 'person' && !player.connected && <span className="text-xs lg:text-sm leading-tight font-semibold">{t('غايب شوي')}</span>}
      {(action ?? note) && (
        <span key={`note-${who}`} data-new={seat.moved} className={`seat-text text-xs lg:text-sm leading-tight font-semibold ${action ? 'underline underline-offset-3' : ''}`}>
          {action ?? note}
        </span>
      )}
      <Said said={said} place={`room-${place as 0 | 1 | 2 | 3}`} />
    </>
  );
  const props = {
    'data-testid': `room-seat-${player.seat}`,
    'data-kind': kind,
    'data-away': (kind === 'person' && !player.connected) || undefined,
    dir: dir(),
    className: `room-seat ${PLACES[place]} w-full max-w-44 min-h-24 lg:min-h-34 px-1.5 py-1.5 rounded-2xl flex flex-col items-center justify-center gap-1`,
  };
  return action ? (
    <button type="button" onClick={onPress} {...props}>
      {content}
    </button>
  ) : (
    <div {...props}>{content}</div>
  );
};

/** The fire and the coffee in the two far corners, where nobody sits. */
const RoomCamp: React.FC<{ calm: boolean }> = ({ calm }) => (
  <div className="room-camp camp" data-calm={calm || undefined} aria-hidden="true">
    <div className="room-coffee">
      <div className="steam">
        <div className="film" style={{ left: '46.7%', top: '52%' }}><i /></div>
        <div className="film" style={{ left: '72%', top: '53%' }}><i /></div>
      </div>
    </div>
    <div className="room-fire">
      <div className="fire">
        <div className="fire-light" />
        <div className="fire-coals" />
      </div>
    </div>
  </div>
);

/** A phone's own share sheet. On a computer copying is quicker. */
const canShare = () => typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;

const optionButton = 'h-12 rounded-xl text-base font-bold flex items-center justify-center gap-2 cursor-pointer';

/** The room before the match: who sits where, and how friends get in. */
export const WaitingRoom: React.FC<WaitingRoomProps> = ({
  match,
  meta,
  connected,
  inDiscord,
  muted,
  unreadChatCount,
  said,
  onToggleMute,
  onOpenChat,
  onSettings,
  onLeave,
  onNotify,
  onUpdateSettings,
  onSetSeat,
  onSwitchSeat,
  onStart,
}) => {
  const [open, setOpen] = useState<Seat | 'rules' | null>(null);
  const calm = useCalm();
  const art = useArt();
  useEffect(() => {
    new Image().src = roomUrl();
  }, []);
  const { players, viewerSeat, settings, roomId } = match;
  const mine = meta.isSpectator ? null : viewerSeat;
  const isHost = mine !== null && meta.hostSeat === mine;
  // A league's rules are fixed, and its matches count only between four members
  const isLeague = meta.contest?.kind === 'league';
  const seats = [0, 1, 2, 3].map((n) => ((viewerSeat + n) % 4) as Seat);
  const openSeats = seats.filter((s) => players[s].open);
  const away = seats.find((s) => !players[s].isBot && !players[s].connected);
  const host = meta.hostSeat === null ? undefined : players[meta.hostSeat];
  const picked = typeof open === 'number' ? players[open] : null;

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(done);
    } catch {
      onNotify('المتصفح ما سمح بالنسخ. انسخ الكود بنفسك');
    }
  };
  const link = `${window.location.origin}/?table=${roomId}`;
  const share = () =>
    navigator.share({ title: t('كمّلهم'), text: t('تعال العب معي بلوت، كود الجلسة {0}', roomId), url: link }).catch(() => {
      // closed without sending
    });

  const setSeat = (seat: Seat, to: 'open' | 'bot') => {
    setOpen(null);
    void onSetSeat(seat, to);
  };
  const fillWithBots = async () => {
    for (const seat of openSeats) if (!(await onSetSeat(seat, 'bot')).ok) return;
  };

  const actionFor = (seat: Seat): string | undefined => {
    if (mine === null || seat === mine || meta.quick) return undefined;
    if (players[seat].open) return isHost ? t('تغيير') : t('اجلس هنا');
    if (!isHost || (isLeague && players[seat].isBot)) return undefined;
    return players[seat].isBot ? t('شيل الكمبيوتر') : t('إخراج');
  };

  const waitingText = meta.quick
    ? t('اكتمل العدد، الصكة تبدأ الحين')
    : mine === null
      ? t('أنت مشاهد')
      : host && !host.isBot
        ? t('ننتظر {0} يبدأ الصكة', host.name)
        : t('ننتظر بداية الصكة');
  const ready = away === undefined ? t('الجلسة جاهزة') : t('ننتظر {0} يرجع', players[away].name);
  const seatsLeft = [ready, t('باقي مقعد واحد فاضي'), t('باقي مقعدين فاضيين'), t('باقي 3 مقاعد فاضية')][openSeats.length];

  const topButton = 'btn-sand relative h-11 min-w-11 rounded-xl flex items-center justify-center gap-1.5 text-sm font-bold whitespace-nowrap cursor-pointer';

  return (
    <div dir={dir()} data-testid="waiting-room" data-calm={calm || undefined} className="kammelhom-lobby-bg safe-page fixed inset-0 h-dvh flex flex-col">
      <header className="topbar-surface shrink-0 py-2 short:py-1.5">
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 min-h-12 flex items-center justify-between gap-2">
          <button type="button" data-testid="btn-leave-room" onClick={onLeave} className={`${topButton} px-3`}>
            <LogOut className="w-5 h-5 rtl:-scale-x-100" />
            {t('خروج')}
          </button>
          <h1 className="min-w-0 truncate text-base sm:text-lg font-bold text-[#f8ebcf]">
            {meta.quick ? (
              t('لعب سريع')
            ) : meta.contest?.kind === 'league' ? (
              <bdi>{meta.contest.name}</bdi>
            ) : meta.isPrivate ? (
              t('جلسة خاصة')
            ) : (
              t('جلسة عامة')
            )}
          </h1>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button type="button" data-testid="room-settings" onClick={onSettings} aria-label={t('الإعدادات')} className={topButton}>
              <Settings className="w-5 h-5" />
            </button>
            <button type="button" onClick={onToggleMute} aria-label={t('الصوت')} aria-pressed={!muted} className={topButton}>
              {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <button type="button" data-testid="phone-chat-btn" onClick={onOpenChat} aria-label={t('دردشة')} className={topButton}>
              <MessageSquare className="w-5 h-5" />
              {unreadChatCount > 0 && (
                <span className="absolute -top-1.5 -end-1.5 min-w-5 h-5 px-1 rounded-full team-us text-xs flex items-center justify-center">
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 min-h-0 w-full max-w-6xl mx-auto p-3 sm:px-5 lg:p-8 grid grid-rows-[minmax(0,1fr)_auto] gap-3 sm:grid-cols-[3fr_minmax(300px,2fr)] sm:grid-rows-[auto_auto] sm:[align-content:safe_center] sm:gap-x-5 lg:gap-x-10 sm:overflow-y-auto">
        {/* Beside each other on a wide screen. On a phone these two scroll above the start button. */}
        <div className="min-h-0 overflow-y-auto -m-3 p-3 -mb-9 pb-9 flex flex-col gap-4 sm:contents">
          <section
            dir="ltr" // the same sides as in the match
            aria-label={t('المقاعد')}
            className="sm:row-span-2 relative flex-1 min-h-80 sm:min-h-0 sm:h-[min(600px,calc(100dvh-9rem-var(--safe-t)-var(--safe-b)))] short:sm:h-[calc(100dvh-5.25rem-var(--safe-t))] grid grid-cols-3 grid-rows-3 gap-2 place-items-center"
          >
            {art === 'assets/look' && <RoomCamp calm={calm} />}
            <Rug className="absolute left-1/2 top-1/2 -translate-1/2 h-[38%] aspect-7/6 max-w-[28%]" />
            <img src={`${art}/jalsa-pack.webp`} alt="" draggable={false} className="pointer-events-none absolute left-1/2 top-1/2 -translate-1/2 w-[27%] max-w-40" />
            {seats.map((seat, place) => (
              <SeatCard
                key={seat}
                player={players[seat]}
                place={place}
                note={seat === mine ? t('أنت') : place === 2 && mine !== null && !players[seat].open ? t('خويك') : undefined}
                isHost={seat === meta.hostSeat && !players[seat].isBot}
                action={actionFor(seat)}
                said={said[seat]}
                onPress={() => {
                  if (!isHost) onSwitchSeat(seat);
                  else if (players[seat].isBot && !players[seat].open) void onSetSeat(seat, 'open');
                  else setOpen(seat);
                }}
              />
            ))}
          </section>

          {!meta.quick && (
            <section className="lobby-panel shrink-0 sm:self-end">
              <div className="p-3 pb-2 lg:p-5 lg:pb-3 flex flex-col gap-3 lg:gap-4">
                <div className="flex items-center sm:short:gap-2 gap-3 justify-between">
                  <span className="text-sm lg:text-base font-bold text-[#d9c7a4]">{t('كود الجلسة')}</span>
                  <output
                    dir="ltr"
                    data-testid="room-code"
                    className={`room-code ${roomId.length > 6 ? 'text-2xl lg:text-3xl tracking-[0.08em]' : 'text-4xl short:text-3xl lg:text-5xl tracking-[0.12em]'} select-all leading-none font-bold tabular-nums text-[#f8ebcf]`}
                  >
                    {roomId}
                  </output>
                </div>
                <div className="grid grid-flow-col auto-cols-fr gap-2.5">
                  <button
                    type="button"
                    data-testid="room-copy-code"
                    onClick={() => void copy(roomId, 'تم نسخ الكود')}
                    className="btn-sand h-11 lg:h-12 px-2 rounded-xl text-sm lg:text-base font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    {t('نسخ الكود')}
                  </button>
                  {!inDiscord && (
                    <button
                      type="button"
                      data-testid="room-invite"
                      onClick={() => void (canShare() ? share() : copy(link, 'تم نسخ الرابط'))}
                      className="btn-sand h-11 lg:h-12 px-2 rounded-xl text-sm lg:text-base font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {canShare() ? <Share2 className="w-4 h-4" /> : <Link className="w-4 h-4" />}
                      {canShare() ? t('أرسل الدعوة') : t('نسخ الرابط')}
                    </button>
                  )}
                </div>
                <div className="border-t-2 border-[var(--line)] pt-2 lg:pt-3 min-h-11 flex items-center justify-between gap-3 text-sm lg:text-base font-bold">
                  <span data-testid="room-rules">
                    {settings.ruleMode === 'qayd' ? t('حر') : t('محدود')}
                    <span className="mx-2 text-[#d9c7a4]" aria-hidden="true">
                      ◆
                    </span>
                    {settings.turnTimeoutSec === 0 ? t('وقت مفتوح') : t('{0}ث للدور', settings.turnTimeoutSec)}
                  </span>
                  {isHost && !isLeague && (
                    <button
                      type="button"
                      data-testid="room-change-rules"
                      onClick={() => setOpen('rules')}
                      className="lobby-quiet h-11 px-3 -me-1 rounded-xl underline underline-offset-4 cursor-pointer"
                    >
                      {t('تغيير')}
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        <section
          className={`lobby-panel sm:col-start-2 ${meta.quick ? 'sm:row-span-2 sm:self-center' : 'sm:self-start'} relative p-3 pb-4 lg:p-5 flex flex-col gap-2.5 lg:gap-4`}
        >
          {isHost && !meta.quick ? (
            <>
              <p role="status" id="room-start-note" className="text-center text-sm lg:text-base font-bold leading-snug">
                {seatsLeft}
              </p>
              <div className="flex sm:max-lg:flex-row lg:flex-col-reverse gap-2.5 lg:gap-4">
                {openSeats.length > 0 && !isLeague && (
                  <button
                    type="button"
                    data-testid="room-fill-bots"
                    disabled={!connected}
                    onClick={() => void fillWithBots()}
                    className="btn-sand flex-1 lg:flex-none h-13 short:h-12 px-2 rounded-xl text-sm lg:text-base font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Bot className="w-5 h-5 shrink-0" />
                    {t('كمّل بالكمبيوتر')}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="waiting-start-btn"
                  aria-describedby="room-start-note"
                  disabled={!connected || openSeats.length > 0 || away !== undefined}
                  onClick={onStart}
                  className="room-go btn-go flex-1 lg:flex-none whitespace-nowrap h-13 short:h-12 lg:h-16 px-2 rounded-xl text-base short:text-sm lg:text-2xl font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play className="w-5 h-5 lg:w-7 lg:h-7 fill-current shrink-0" />
                  {t('ابدأ الصكة')}
                </button>
              </div>
            </>
          ) : (
            <p role="status" data-testid="room-wait" className="min-h-11 flex items-center justify-center gap-2.5 text-base lg:text-lg font-bold">
              <Spinner />
              {waitingText}
            </p>
          )}
        </section>
      </main>

      {open === 'rules' && (
        <LobbyDialog title={t('إعدادات الجلسة')} testId="room-rules-dialog" maxWidth="max-w-md short:max-w-xl" onClose={() => setOpen(null)}>
          <div className="flex flex-col gap-4 short:gap-3">
            <RuleOptions rules={settings} onChange={onUpdateSettings} />
            <button type="button" onClick={() => setOpen(null)} className={`btn-go mt-1 mb-1 ${optionButton}`}>
              {t('تم')}
            </button>
          </div>
        </LobbyDialog>
      )}

      {/* The seat may have changed while the window was open */}
      {picked && isHost && picked.seat !== mine && (picked.open || !picked.isBot) && (
        <LobbyDialog
          title={picked.open ? t('مقعد فاضي') : t('تطلّع {0} من الجلسة؟', picked.name)}
          testId="room-seat-dialog"
          maxWidth="max-w-sm"
          onClose={() => setOpen(null)}
        >
          <div className="flex flex-col gap-3 mb-1">
            {picked.open ? (
              <>
                {!isLeague && (
                  <button
                    type="button"
                    data-testid="seat-to-bot"
                    onClick={() => setSeat(picked.seat, 'bot')}
                    className={`btn-sand ${optionButton}`}
                  >
                    <Bot className="w-5 h-5" />
                    {t('حط كمبيوتر')}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="seat-sit"
                  onClick={() => {
                    setOpen(null);
                    onSwitchSeat(picked.seat);
                  }}
                  className={`btn-sand ${optionButton}`}
                >
                  {t('اجلس هنا')}
                </button>
              </>
            ) : (
              <>
                <p className="text-base font-semibold leading-relaxed">{t('ما يقدر يرجع لهذي الجلسة بعدها.')}</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button type="button" onClick={() => setOpen(null)} className={`btn-sand ${optionButton}`}>
                    {t('رجوع')}
                  </button>
                  <button
                    type="button"
                    data-testid="seat-remove"
                    onClick={() => setSeat(picked.seat, 'open')}
                    className={`btn-night ${optionButton}`}
                  >
                    {t('إخراج')}
                  </button>
                </div>
              </>
            )}
          </div>
        </LobbyDialog>
      )}
    </div>
  );
};
