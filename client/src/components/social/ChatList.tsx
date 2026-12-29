import type { Seat, SeatPlayer } from '@kammelhom/engine';
import { ArrowDown } from '../Icons';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t, useLang } from '../../i18n';
import { groupChat } from '../../net/chat';
import type { ChatMessage, SpectatorInfo } from '../../net/useGameSocket';
import { Avatar } from '../lobby/LobbyParts';
import { fitWords } from './fitWords';
import { isHidden, useHidden } from './hidden';

/** Closer to the end than this counts as reading the newest. */
const NEAR_END = 60;

const ChatWords: React.FC<{ text: string }> = ({ text }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => fitWords(ref.current!, text, ref.current!.parentElement!), [text]);
  return <span ref={ref} dir="auto" className="chat-words">{text}</span>;
};

/** The messages of this table: mine on one side, everyone else's on the other. */
export const ChatList: React.FC<{
  chat: ChatMessage[];
  players: Record<Seat, SeatPlayer>;
  spectators: SpectatorInfo[];
  /** Absent for spectators. */
  me?: Seat;
}> = ({ chat, players, spectators, me }) => {
  const lang = useLang();
  const hidden = useHidden();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const atEnd = useRef(true);
  const [isBehind, setIsBehind] = useState(false);
  const shown = useMemo(() => chat.filter((m) => m.isSystem || !isHidden(m.seat, m.senderName)), [chat, hidden]);
  const newest = shown.at(-1);
  /** Already there when the list was opened. */
  const [old] = useState(() => new Set(chat.map((m) => m.id)));

  const wrote = (seat: Seat | undefined, name: string) =>
    seat !== undefined && players[seat].name === name ? players[seat] : undefined;
  /** I may have changed seats before the match. */
  const isMine = (seat: Seat | undefined, name: string) =>
    me !== undefined && seat !== undefined && players[me].name === name && (seat === me || !wrote(seat, name));
  const avatarOf = (seat: Seat | undefined, name: string) =>
    wrote(seat, name)?.avatarUrl ?? spectators.find((s) => name === `${s.name} (مشاهد)`)?.avatarUrl;

  const toEnd = () => {
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  };

  useEffect(() => {
    if (!newest) return;
    if (atEnd.current || isMine(newest.seat, newest.senderName)) toEnd();
    else setIsBehind(true);
  }, [newest?.id]);

  // The list gets shorter when the keyboard or the emotes open
  useEffect(() => {
    const box = boxRef.current!;
    const watch = new ResizeObserver(() => atEnd.current && toEnd());
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const onScroll = () => {
    const box = boxRef.current!;
    atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END;
    if (atEnd.current) setIsBehind(false);
  };

  const time = (at: number) =>
    new Date(at).toLocaleTimeString(lang === 'ar' ? 'ar-u-nu-latn' : 'en', { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="chat-ground relative flex-1 min-h-0 flex">
      <div
        ref={boxRef}
        onScroll={onScroll}
        role="log"
        data-testid="phone-chat-list"
        className="lobby-scroll flex-1 min-w-0 overflow-y-auto overscroll-contain p-3 flex flex-col gap-3 text-base"
      >
        {shown.length === 0 && <div className="chat-none my-auto">{t('لا توجد رسائل بعد')}</div>}
        {groupChat(shown).map((g) => {
          if (g.isSystem) {
            return (
              <p key={g.id} className="self-center text-xs font-semibold text-center text-[#5b4128] px-3">
                {t(g.messages[0].text)}
              </p>
            );
          }
          const mine = isMine(g.seat, g.senderName);
          const name = g.seat === undefined ? t(g.senderName) : g.senderName;
          return (
            <div key={g.id} data-mine={mine} className="chat-group">
              {!mine && <Avatar name={name} url={avatarOf(g.seat, g.senderName)} className="w-9 h-9 text-base" />}
              <div className="min-w-0 flex flex-col gap-1">
                {!mine && <bdi className="text-sm font-bold truncate">{name}</bdi>}
                {g.messages.map((m, i) => (
                  <p
                    key={m.id}
                    className={`chat-line ${i === (mine ? g.messages.length - 1 : 0) ? 'chat-tail' : ''} ${old.has(m.id) ? '' : 'chat-new'}`}
                  >
                    <ChatWords text={m.text} />
                  </p>
                ))}
                <time className="text-xs font-semibold text-[#5b4128]">{time(g.messages.at(-1)!.createdAt)}</time>
              </div>
            </div>
          );
        })}
      </div>
      {isBehind && (
        <button
          type="button"
          data-testid="chat-to-newest"
          onClick={toEnd}
          className="btn-gold animate-pop-in absolute bottom-3 inset-x-0 mx-auto w-max h-11 px-4 rounded-full text-sm font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowDown className="w-4 h-4" />
          {t('رسائل جديدة')}
        </button>
      )}
    </div>
  );
};
