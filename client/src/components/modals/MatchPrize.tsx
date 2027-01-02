import React from 'react';
import { Bot, Trophy } from '../Icons';
import { ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { CardBack } from '../cards/PlayingCard';
import { cardFaceUrl } from '../cards/cardFace';
import { nameOf, t } from '../../i18n';
import { settings, useSettings } from '../../settings';

/** A piece of the picture and the shade it throws. Both lie where they were rendered (look.css). */
const Piece: React.FC<{ name: string }> = ({ name }) => (
  <>
    <i className={`${name}-on`} />
    <i className={name} />
  </>
);

const ACES = ['clubs', 'hearts', 'spades', 'diamonds'] as const;
/** The same moment in the clean look: the four aces, and a medal that lands on them with the last chord. */
const PlainWin: React.FC = () => (
  <>
    {ACES.map((suit) => <img key={suit} src={cardFaceUrl({ rank: 'A', suit })} alt="" draggable={false} className={`plain-ace win-${suit}`} />)}
    <span className="win-dallah plain-medal"><Trophy /></span>
  </>
);

const Winner: React.FC<{ match: ClientMatchView; seat: Seat }> = ({ match, seat }) => {
  const p = match.players[seat];
  return (
    <div className="winner">
      <span className="winner-face">
        {p.avatarUrl ? <img src={p.avatarUrl} alt="" /> : <b>{nameOf(p).slice(0, 1)}</b>}
      </span>
      <span className="face-ring" aria-hidden="true" />
      <bdi className="winner-name">
        {p.isBot && <Bot size={28} strokeWidth={2.6} aria-label={t('كمبيوتر')} />}
        <span>{nameOf(p)}</span>
      </bdi>
    </div>
  );
};

/** Coffee for the winners: the four aces are thrown on the tray with the drum, and the pot lands with the last chord. */
export const WinPrize: React.FC<{ match: ClientMatchView }> = ({ match }) => (
  <div className="prize">
    <div className="win-scene" aria-hidden="true">
      <i className="win-ring" />
      {useSettings().look === 'clean' ? <PlainWin /> : (
        <>
          <img src="assets/look/win-tray.webp" alt="" draggable={false} />
          {['win-dallah', 'win-clubs', 'win-hearts', 'win-spades', 'win-diamonds'].map((n) => (
            <Piece key={n} name={n} />
          ))}
        </>
      )}
    </div>
    <Winner match={match} seat={match.viewerSeat} />
    <Winner match={match} seat={partnerOf(match.viewerSeat)} />
  </div>
);

/** The cards are put down and the empty cup tips over. */
export const LosePrize: React.FC = () => (
  <div className="prize" aria-hidden="true">
    <div className="lose-scene">
      {useSettings().look === 'clean'
        ? [1, 2, 3].map((n) => <CardBack key={n} className={`plain-back lose-card${n}`} />)
        : ['lose-card1', 'lose-card2', 'lose-card3', 'lose-cup'].map((n) => <Piece key={n} name={n} />)}
    </div>
  </div>
);

/** Fetches the pictures while النشرة of the last round is read, so nothing is missing when the music starts. */
export const loadPrize = (won: boolean): void => {
  if (settings().look === 'clean') return;
  for (const name of won ? ['win-tray', 'win-parts', 'win-bits'] : ['lose-parts']) new Image().src = `assets/look/${name}.webp`;
};

const BITS = 20;

/** Woven diamonds thrown up from behind the window when the pot lands. */
export const WinBits: React.FC = () => (
  <div aria-hidden="true" className="win-bits">
    {Array.from({ length: BITS }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const far = ((i * 7) % BITS) / BITS;
      return (
        <i
          key={i}
          style={
            {
              '--x': `${side * (110 + far * 620)}px`,
              '--up': `${-230 - ((i * 5) % 9) * 46 + far * 110}px`,
              '--fall': `${620 + ((i * 11) % 7) * 90}px`,
              '--spin': `${side * (260 + ((i * 13) % 5) * 90)}deg`,
              '--size': `${46 + ((i * 7) % 4) * 10}px`,
              '--far': `${1120 + ((i * 131) % 400)}ms`,
              backgroundPosition: `${(i % 3) * 50}% 0`,
            } as React.CSSProperties
          }
        />
      );
    })}
  </div>
);
