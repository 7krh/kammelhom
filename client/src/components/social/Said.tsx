import type { Callout } from '@kammelhom/engine';
import React from 'react';
import { useCalm } from '../../animations/useMotion';
import { t } from '../../i18n';
import { pictureOf } from './emotes';
import type { Said as SaidNow } from './useSocial';
import '../../styles/social.css';

/**
 * An emote or a chat message beside the player it came from. It never looks like a game call,
 * and gives way to one.
 */
export const Said: React.FC<{
  said?: SaidNow;
  call?: Callout;
  place: 'left' | 'right' | 'top' | 'me' | 'my-words' | 'room-0' | 'room-1' | 'room-2' | 'room-3';
}> = ({ said, call, place }) => {
  const isCalm = useCalm();
  if (!said) return null;
  const { emote, text } = said;
  if (emote && call && call.createdAt >= said.createdAt) return null;
  if (place === 'my-words' && call) return null;

  const isFace = emote !== undefined && emote.id === emote.picture;
  if ((place === 'me' && !isFace) || (place === 'my-words' && isFace)) return null;
  const words = text ?? (emote ? t(emote.text) : '');

  return (
    <div
      key={said.id}
      data-testid="said"
      data-place={place}
      className={`said said-${place.startsWith('room') ? `room said-${place}` : place} ${isFace ? 'said-face' : 'said-words'} ${isCalm ? 'said-calm' : ''}`}
      style={{ '--stay': `${said.stayMs}ms` } as React.CSSProperties}
    >
      {emote && <img src={pictureOf(emote)} alt={isFace ? words : ''} draggable={false} className={`emote-${emote.picture}`} />}
      {!isFace && (
        <p dir="auto" className={words.length > 16 ? 'said-long' : ''}>
          {words}
        </p>
      )}
    </div>
  );
};
