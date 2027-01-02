import React, { useEffect } from 'react';
import { teamOf, type RoundState } from '@kammelhom/engine';
import { dir, t, useLang, type Lang } from '../../i18n';
import { settings, useSettings } from '../../settings';

const SHOW_MS = 1050;

const picture = (name: string) => `assets/look/kaboot-${name}.webp`;
const pictures = (won: boolean, lang: Lang) => {
  const kind = won ? 'win' : 'lose';
  return {
    band: picture(`band-${kind}`),
    roll: picture(`roll-${kind}`),
    word: picture(`${lang}-${kind}`),
    shadow: picture(`${lang}-shadow`),
    ...(won && { pieces: picture('pieces'), dust: picture('dust') }),
  };
};

/** Scraps of the band that jump up when the word hits it: where each one flies, how big it is and how it turns. */
const SCRAPS = [
  [-500, -70, 89, 210], [-420, -250, 68, -160], [-300, -330, 94, 130], [-170, -250, 57, 260], [-60, -400, 81, -190], [90, -290, 62, 150], [210, -380, 92, -120], [330, -240, 65, 230],
  [470, -290, 78, -210], [520, -40, 86, 170], [430, 190, 62, -250], [300, 330, 89, 140], [130, 260, 59, -170], [-70, 370, 78, 200], [-260, 280, 65, -140], [-430, 230, 92, 180],
];

/** Fetches the pictures as soon as one team has taken the first three tricks. */
export function useKabootPictures(round: Pick<RoundState, 'completedTricks'> | null | undefined, myTeam: 'us' | 'them'): void {
  const tricks = round?.completedTricks ?? [];
  const team = tricks.length >= 3 ? teamOf(tricks[0].winnerSeat) : null;
  const lang = useLang();
  const near = team !== null && tricks.every((trick) => teamOf(trick.winnerSeat) === team);
  useEffect(() => {
    if (near && settings().look === 'camp') for (const url of Object.values(pictures(team === myTeam, lang))) new Image().src = url;
  }, [near, team, myTeam, lang]);
}

/** كبوت: one team took every trick. A woven band rolls out and the word drops on it. The scores come right after, or at once with a tap. */
export const CelebrationOverlay: React.FC<{ won: boolean; onDone: () => void }> = ({ won, onDone }) => {
  const lang = useLang();
  const plain = useSettings().look === 'clean';

  useEffect(() => {
    const id = window.setTimeout(onDone, SHOW_MS);
    return () => window.clearTimeout(id);
  }, []);

  const { band, roll, word, shadow } = pictures(won, lang);
  return (
    <div
      data-testid="kaboot-overlay"
      data-won={won}
      onClick={onDone}
      className="kaboot absolute inset-y-0 -inset-x-[2000px] z-50 flex items-center justify-center cursor-pointer"
      style={plain ? undefined : { '--band': `url('/${band}')`, '--roll': `url('/${roll}')`, '--word': `url('/${word}')` } as React.CSSProperties}
    >
      <div className="animate-fade-in absolute inset-0 bg-black/55" />
      <div aria-hidden="true" className="kaboot-band">
        {/* Two halves, each rolling out from the middle */}
        {[1, -1].map((side) => (
          <div key={side} className="kaboot-half" style={{ '--side': side } as React.CSSProperties}>
            <div className="kaboot-open">
              <div className="kaboot-cloth" />
            </div>
            <div className="kaboot-edge">
              <div className="kaboot-roll" />
            </div>
          </div>
        ))}
      </div>
      <div className="relative">
        {won && <div aria-hidden="true" className="kaboot-dust" />}
        {won &&
          SCRAPS.map(([x, y, size, turn], i) => (
            <i
              key={i}
              aria-hidden="true"
              className="kaboot-scrap"
              style={{ '--x': `${x}px`, '--y': `${y}px`, '--size': `${size}px`, '--turn': `${turn}deg`, '--long': 0.86 + (i % 3) * 0.07, backgroundPosition: `${((i * 2) % 5) * 25}% 0` } as React.CSSProperties}
            />
          ))}
        {!plain && <img src={shadow} alt="" draggable={false} className="kaboot-shadow" />}
        <div className="kaboot-word">
          {plain ? <span dir={dir()} className="shout">{t('كبوت!')}</span> : <img src={word} alt={t('كبوت!')} draggable={false} />}
          {won && !plain && <div aria-hidden="true" className="kaboot-glint"><i /></div>}
        </div>
      </div>
    </div>
  );
};
