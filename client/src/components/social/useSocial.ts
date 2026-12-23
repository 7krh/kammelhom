import { emoteOf, type Callout, type ClientMatchView, type Emote, type Seat } from '@kammelhom/engine';
import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/sounds';
import { createNewsReader, fitsBubble, readingMs } from '../../net/chat';
import { EMPTY_META, type ChatMessage, type RoomMeta } from '../../net/useGameSocket';
import { settings } from '../../settings';
import { loadEmotePictures } from './emotes';
import { isHidden, openHidden } from './hidden';

/** What shows beside a player for a moment: an emote, or a chat message. */
export interface Said {
  id: string;
  createdAt: number;
  stayMs: number;
  emote?: Emote;
  text?: string;
}

export type SaidBySeat = Partial<Record<Seat, Said>>;

const EMOTE_MS = 2200;

/** Emotes and messages as they arrive, one for each player, and how many messages were missed. */
export function useSocial(match: ClientMatchView, meta: RoomMeta, connected: boolean, chatOpen: boolean) {
  const [said, setSaid] = useState<SaidBySeat>({});
  const [unread, setUnread] = useState(0);
  const timers = useRef<Partial<Record<Seat, number>>>({});
  const news = useRef({ roomId: '', callouts: createNewsReader<Callout>(), chat: createNewsReader<ChatMessage>() });
  const me = meta.isSpectator ? undefined : match.viewerSeat;

  useEffect(() => {
    loadEmotePictures();
    const running = timers.current;
    return () => Object.values(running).forEach((id) => window.clearTimeout(id));
  }, []);

  if (news.current.roomId !== match.roomId) {
    news.current = { roomId: match.roomId, callouts: createNewsReader(), chat: createNewsReader() };
    openHidden(match.roomId);
  }

  const show = (seat: Seat, next: Said) => {
    window.clearTimeout(timers.current[seat]);
    setSaid((all) => ({ ...all, [seat]: next }));
    timers.current[seat] = window.setTimeout(() => setSaid((all) => ({ ...all, [seat]: undefined })), next.stayMs);
  };

  useEffect(() => {
    for (const c of news.current.callouts(match.callouts, connected)) {
      const emote = emoteOf(c.emote);
      if (!emote || !settings().showEmotes || isHidden(c.seat, match.players[c.seat].name)) continue;
      show(c.seat, { id: c.id, createdAt: c.createdAt, stayMs: EMOTE_MS, emote });
      soundEngine.playEmote(emote.id);
    }
  }, [match.callouts, connected]);

  useEffect(() => {
    let missed = 0;
    for (const m of news.current.chat(meta.chat, connected && meta !== EMPTY_META)) {
      if (m.isSystem || isHidden(m.seat, m.senderName)) continue;
      const shown = m.seat !== undefined && settings().showChat;
      if (shown) show(m.seat!, { id: m.id, createdAt: m.createdAt, stayMs: readingMs(m.text), text: m.text });
      // One that was read beside the player is not news any more
      const wasRead = shown && !document.hidden && fitsBubble(m.text);
      if (m.seat !== me && !wasRead) missed += 1;
    }
    if (missed) setUnread((n) => n + missed);
  }, [meta.chat, connected]);

  useEffect(() => {
    if (chatOpen) setUnread(0);
  }, [chatOpen, unread]);

  return { said, unread: chatOpen ? 0 : unread };
}
