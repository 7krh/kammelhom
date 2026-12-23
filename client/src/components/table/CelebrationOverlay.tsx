import React, { useEffect } from 'react';
import { Burst } from '../../animations/Burst';
import { useMotion } from '../../animations/useMotion';
import { dir, t } from '../../i18n';

const SHOW_MS = 1050;

/** كبوت: one team took every trick. The scores come right after, or at once with a tap. */
export const CelebrationOverlay: React.FC<{ won: boolean; onDone: () => void }> = ({ won, onDone }) => {
  const wordRef = useMotion(won ? 'kabootWin' : 'kabootLoss');

  useEffect(() => {
    const id = window.setTimeout(onDone, SHOW_MS);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div
      data-testid="kaboot-overlay"
      onClick={onDone}
      className="animate-fade-in absolute inset-y-0 -inset-x-[2000px] z-50 flex items-center justify-center bg-black/55 cursor-pointer"
    >
      <div className={`kaboot-band ${won ? 'kaboot-band-won' : ''}`} />
      <div className="relative">
        {won && <Burst count={16} from={190} to={520} size={64} delayMs={260} />}
        <div ref={wordRef} dir={dir()} className={`shout relative text-[210px] ${won ? '' : 'shout-loss'}`}>
          {t('كبوت!')}
        </div>
      </div>
    </div>
  );
};
