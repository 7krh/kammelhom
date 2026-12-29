import React, { useEffect } from 'react';
import { teamOf, type RoundState } from '@kammelhom/engine';
import { Burst } from '../../animations/Burst';
import { t, useLang, type Lang } from '../../i18n';

const SHOW_MS = 1050;

const picture = (name: string) => `assets/look/kaboot-${name}.webp`;
const pictures = (won: boolean, lang: Lang) => {
  const kind = won ? 'win' : 'lose';
  return { band: picture(`band-${kind}`), word: picture(`${lang}-${kind}`), shadow: picture(`${lang}-shadow`) };
};

/** Fetches the pictures as soon as one team has taken the first three tricks. */
export function useKabootPictures(round: Pick<RoundState, 'completedTricks'> | null | undefined, myTeam: 'us' | 'them'): void {
  const tricks = round?.completedTricks ?? [];
  const team = tricks.length >= 3 ? teamOf(tricks[0].winnerSeat) : null;
  const lang = useLang();
  const near = team !== null && tricks.every((trick) => teamOf(trick.winnerSeat) === team);
  useEffect(() => {
    if (near) for (const url of Object.values(pictures(team === myTeam, lang))) new Image().src = url;
  }, [near, team, myTeam, lang]);
}

/** كبوت: one team took every trick. A woven band rolls out and the word drops on it. The scores come right after, or at once with a tap. */
export const CelebrationOverlay: React.FC<{ won: boolean; onDone: () => void }> = ({ won, onDone }) => {
  const lang = useLang();

  useEffect(() => {
    const id = window.setTimeout(onDone, SHOW_MS);
    return () => window.clearTimeout(id);
  }, []);

  const { band, word, shadow } = pictures(won, lang);
  return (
    <div
      data-testid="kaboot-overlay"
      data-won={won}
      onClick={onDone}
      className="kaboot absolute inset-y-0 -inset-x-[2000px] z-50 flex items-center justify-center cursor-pointer"
      style={{ '--band': `url('/${band}')`, '--word': `url('/${word}')` } as React.CSSProperties}
    >
      <div className="animate-fade-in absolute inset-0 bg-black/55" />
      <div aria-hidden="true" className="kaboot-band">
        {/* Two halves, each rolling out from the middle */}
        {[1, -1].map((side) => (
          <div key={side} className="kaboot-half" style={{ '--side': side } as React.CSSProperties}>
            <div className="kaboot-open">
              <div className="kaboot-cloth" />
              <div className="kaboot-roll" />
            </div>
          </div>
        ))}
      </div>
      <div className="relative">
        {won && <div aria-hidden="true" className="kaboot-dust" />}
        {won && <Burst count={16} from={190} to={520} size={64} delayMs={390} />}
        <img src={shadow} alt="" draggable={false} className="kaboot-shadow" />
        <div className="kaboot-word">
          <img src={word} alt={t('كبوت!')} draggable={false} />
          {won && <div aria-hidden="true" className="kaboot-glint"><i /></div>}
        </div>
      </div>
    </div>
  );
};
