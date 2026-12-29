import { ArrowUp, Smile } from '../Icons';
import React, { useRef, useState } from 'react';
import { t } from '../../i18n';
import { EmotePicker, EmoteRest } from './EmotePicker';

const QUICK_REPLIES = ['هلا والله', 'لحظة وراجع', 'يعطيكم العافية'];

/** Pressing it leaves the keyboard open. */
const keepFocus = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

export const ChatComposer: React.FC<{
  onSendChat: (text: string) => void;
  /** Absent for spectators. */
  onSendEmote?: (id: string) => void;
}> = ({ onSendChat, onSendEmote }) => {
  const [input, setInput] = useState('');
  const [showEmotes, setShowEmotes] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean) return;
    onSendChat(clean);
    setInput('');
    inputRef.current?.focus();
  };

  return (
    <div className="min-h-0 bg-[var(--night-800)] border-t-2 border-[var(--line)] flex flex-col">
      {showEmotes && onSendEmote ? (
        <div className="lobby-scroll min-h-0 overflow-y-auto">
          <EmotePicker onSend={onSendEmote} />
        </div>
      ) : (
        <div className="short:hidden px-3 pt-2.5 flex justify-between gap-1.5">
          {QUICK_REPLIES.map((text) => (
            <button
              key={text}
              type="button"
              onMouseDown={keepFocus}
              onClick={() => onSendChat(t(text))}
              className="lobby-choice flex-auto h-11 px-2 max-[339px]:px-1.5 rounded-xl text-sm max-[339px]:text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              {t(text)}
            </button>
          ))}
        </div>
      )}
      <form onSubmit={handleSubmit} className="shrink-0 p-3 short:py-2 flex items-center gap-2">
        {onSendEmote && (
          <button
            type="button"
            data-testid="chat-emotes"
            aria-expanded={showEmotes}
            aria-label={t('تعابير')}
            onClick={() => setShowEmotes((v) => !v)}
            className={`${showEmotes ? 'btn-gold' : 'btn-sand'} relative w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0`}
          >
            <Smile className="w-6 h-6" />
            <EmoteRest />
          </button>
        )}
        <input
          ref={inputRef}
          type="text"
          dir="auto"
          data-testid="phone-chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => setShowEmotes(false)}
          placeholder={t('اكتب رسالتك...')}
          maxLength={140}
          enterKeyHint="send"
          autoComplete="off"
          className="flex-1 min-w-0 h-11 rounded-xl bg-[var(--night-900)] border-2 border-[var(--line)] focus:border-[#eab43c] outline-none px-3 text-base text-white placeholder:text-[#a8967a] select-text"
        />
        <button
          type="submit"
          data-testid="phone-chat-send"
          disabled={!input.trim()}
          onMouseDown={keepFocus}
          className="btn-gold w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
          aria-label={t('إرسال')}
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      </form>
    </div>
  );
};
