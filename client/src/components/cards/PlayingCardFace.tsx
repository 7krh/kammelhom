import React from 'react';
import type { Card } from '@kammelhom/engine';
import { getCourtArtUrl } from './cardAssets';
import { cardFaceUrl } from './cardFace';

/** The face of a card, `small` for one under about 55 px. Every server update brings new card objects, so it is kept while the card is the same. */
export const PlayingCardFace = React.memo(function PlayingCardFace({ card, small }: { card: Card; small?: boolean }) {
  const isCourt = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';
  return (
    <>
      <img
        src={cardFaceUrl(card, small)}
        alt={`${card.rank} ${card.suit}`}
        decoding="sync"
        draggable={false}
        className="card-drawing w-full h-full block select-none"
      />
      {isCourt && (
        <img
          src={getCourtArtUrl(card)}
          alt=""
          decoding="sync"
          draggable={false}
          className={`card-drawing absolute ${small ? 'left-[33%] top-[21.5%] h-[67.84%] w-[62%]' : 'left-[16.5%] top-[13.34%] h-[73.31%] w-[67%]'} max-w-none select-none`}
        />
      )}
    </>
  );
}, (a, b) => a.card.id === b.card.id && a.small === b.small);
