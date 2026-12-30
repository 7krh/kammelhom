import { FACE_EMOTES, PHRASE_EMOTES } from '@kammelhom/engine';
import React, { useState } from 'react';
import { dir, t } from '../../i18n';
import { REST_MS, lastEmote, pictureOf, recentFirst, sendEmote, useEmotes } from './emotes';
import '../../styles/social.css';

/** A dark cover that drains while the player has to wait. */
export const EmoteRest: React.FC = () =>
  useEmotes().resting ? <span className="emote-rest" style={{ animationDuration: `${REST_MS}ms` }} /> : null;

/** Faces first, words below. Sized by its font size, so it fits the scaled table and the page. */
export const EmotePicker: React.FC<{ onSend: (id: string) => void }> = ({ onSend }) => {
  const { recent, resting } = useEmotes();
  // They keep their places while it is open
  const [faces] = useState(() => recentFirst(FACE_EMOTES, recent));
  const [phrases] = useState(() => recentFirst(PHRASE_EMOTES, recent));

  return (
    <div dir={dir()} data-testid="emote-picker" data-sound="none" className="emote-picker">
      <div className="emote-faces">
        {faces.map((e) => (
          <button
            key={e.id}
            type="button"
            data-emote={e.id}
            aria-label={t(e.text)}
            title={t(e.text)}
            disabled={resting}
            onClick={() => sendEmote(e.id, onSend)}
          >
            <img src={pictureOf(e)} alt="" fetchPriority="low" draggable={false} />
          </button>
        ))}
      </div>
      <div className="emote-phrases">
        {phrases.map((e) => (
          <button
            key={e.id}
            type="button"
            data-emote={e.id}
            disabled={resting}
            onClick={() => sendEmote(e.id, onSend)}
            className="btn-sand"
          >
            {t(e.text)}
          </button>
        ))}
      </div>
    </div>
  );
};

/** Sends the last emote again with one tap. */
export const QuickEmote: React.FC<{ onSend: (id: string) => void; className: string }> = ({ onSend, className }) => {
  const { recent, resting } = useEmotes();
  const emote = lastEmote(recent);
  return (
    <button
      type="button"
      data-testid="quick-emote"
      data-sound="none"
      aria-label={t('أرسل {0}', t(emote.text))}
      disabled={resting}
      onClick={() => sendEmote(emote.id, onSend)}
      className={className}
    >
      <img src={pictureOf(emote)} alt="" draggable={false} className="quick-emote" />
      <EmoteRest />
    </button>
  );
};
