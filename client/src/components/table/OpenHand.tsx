import React, { useState } from 'react';
import type { Card } from '@kammelhom/engine';
import { isStill } from '../../animations/cardMotion';
import { cutOf } from '../cards/PlayingCard';
import { cardTipUrl } from '../cards/cardFace';

/** The hand of another player for everybody to see: small cards beside the seat. Looks: replay.css */
export const OpenHand: React.FC<{ cards: Card[]; place: string }> = ({ cards, place }) => {
  /** Shown by a press. After a jump in the match they already lie there. */
  const [shown] = useState(() => !isStill());
  return (
    <div data-testid="open-hand" className="seat-open-hand" data-place={place} data-shown={shown || undefined} dir="ltr">
      {cards.map((c, i) => (
        <span key={c.id} style={{ ...cutOf(c), '--i': i } as React.CSSProperties}>
          <img src={cardTipUrl(c)} alt={`${c.rank} ${c.suit}`} decoding="sync" draggable={false} />
        </span>
      ))}
    </div>
  );
};
