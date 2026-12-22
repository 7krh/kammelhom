import React, { useEffect, useState } from 'react';
import { ClientMatchView, teamOf } from '@kammelhom/engine';
import { useMotion } from '../../animations/useMotion';
import { t } from '../../i18n';

interface CelebrationOverlayProps {
  match: ClientMatchView;
}

export const CelebrationOverlay: React.FC<CelebrationOverlayProps> = ({
  match,
}) => {
  const [dismissedRound, setDismissedRound] = useState<number>(-1);
  const summary = match.round?.summary;
  const roundNum = summary?.roundNumber ?? -1;

  const isKaboot =
    (match.phase === 'round_over' || match.phase === 'match_over') &&
    summary?.outcome === 'kaboot' &&
    dismissedRound !== roundNum;

  const myTeam = teamOf(match.viewerSeat);
  const weWonKaboot =
    isKaboot && summary
      ? myTeam === 'us'
        ? summary.pointsUs > summary.pointsThem
        : summary.pointsThem > summary.pointsUs
      : false;

  const wordRef = useMotion(weWonKaboot ? 'kabootWin' : 'kabootLoss', isKaboot);
  const sunRaysRef = useMotion<HTMLImageElement>('rays', isKaboot && weWonKaboot);

  useEffect(() => {
    if (!isKaboot) return;
    const id = window.setTimeout(() => setDismissedRound(roundNum), 1650);
    return () => window.clearTimeout(id);
  }, [isKaboot, roundNum]);

  if (!isKaboot) return null;

  return (
    <div
      onClick={() => setDismissedRound(roundNum)}
      className="absolute inset-y-0 -inset-x-[2000px] z-50 flex items-center justify-center bg-black/40 cursor-pointer"
    >
      <div className="relative flex items-center justify-center w-[760px] h-[500px]">
        {weWonKaboot && (
          <>
            <img
              ref={sunRaysRef}
              src="/assets/fx/win-burst.webp"
              alt=""
              draggable={false}
              className="absolute inset-0 w-full h-full object-contain mix-blend-screen"
            />
            <img
              src="/assets/fx/star-glow.webp"
              alt=""
              draggable={false}
              className="absolute top-6 right-12 w-28 h-28 object-contain animate-ping"
            />
            <img
              src="/assets/fx/star-glow.webp"
              alt=""
              draggable={false}
              className="absolute bottom-8 left-12 w-24 h-24 object-contain animate-pulse"
            />
          </>
        )}

        <div
          ref={wordRef}
          className={`shout relative z-10 text-[190px] ${weWonKaboot ? '' : 'shout-loss'}`}
        >
          {t('كبوت!')}
        </div>
      </div>
    </div>
  );
};
