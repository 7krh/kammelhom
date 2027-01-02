import React from 'react';
import type { Card } from '@kammelhom/engine';
import { getCourtArtUrl } from './cardAssets';
import { cardFaceUrl } from './cardFace';
import { useSettings } from '../../settings';

/** The face of a card, the same at every size. Every server update brings new card objects, so it is kept while the card is the same. */
export const PlayingCardFace = React.memo(function PlayingCardFace({ card }: { card: Card }) {
  useSettings(); // the player can change the cards in the middle of a game
  const isCourt = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';
  return (
    <>
      <img
        src={cardFaceUrl(card)}
        alt={`${card.rank} ${card.suit}`}
        decoding="sync"
        draggable={false}
        className="card-drawing w-full h-full block select-none"
      />
      {isCourt && (
        <img
          src={getCourtArtUrl(card)}
          alt=""
          fetchPriority="high"
          decoding="sync"
          draggable={false}
          className="card-drawing absolute left-[16.5%] top-[13.34%] h-[73.31%] w-[67%] max-w-none select-none"
        />
      )}
    </>
  );
}, (a, b) => a.card.id === b.card.id);
