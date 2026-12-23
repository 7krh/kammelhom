import React, { useEffect, useRef } from 'react';
import { Bot } from 'lucide-react';
import { ClientMatchView, Seat, teamOf } from '@kammelhom/engine';
import { VS_INTRO_MS } from '../../animations/cardMotion';
import { useMotion } from '../../animations/useMotion';
import { dir, levelName, nameOf, t } from '../../i18n';

interface VsIntroOverlayProps {
  match: ClientMatchView;
  onComplete: () => void;
}

export const VsIntroOverlay: React.FC<VsIntroOverlayProps> = ({
  match,
  onComplete,
}) => {
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const viewer = match.viewerSeat;
  const myTeam = teamOf(viewer);

  const usSeats: Seat[] = ([0, 1, 2, 3] as Seat[]).filter((s) => teamOf(s) === myTeam);
  const themSeats: Seat[] = ([0, 1, 2, 3] as Seat[]).filter((s) => teamOf(s) !== myTeam);

  const vsTextRef = useMotion('stamp');

  useEffect(() => {
    const id = window.setTimeout(() => onCompleteRef.current(), VS_INTRO_MS);
    return () => window.clearTimeout(id);
  }, []);

  // A plain function, not a component: a component made here would restart on every update
  const face = (seat: Seat, side: 'us' | 'them', delayMs: number) => {
    const p = match.players[seat];
    return (
      <div key={seat} dir={dir()} className="vs-face w-[330px] text-center" style={{ animationDelay: `${delayMs}ms` }}>
        <div
          className={`mx-auto flex h-[190px] w-[190px] items-center justify-center overflow-hidden rounded-full border-6 border-[var(--line)] land:h-[150px] land:w-[150px] ${side === 'us' ? 'bg-[#f8ebcf] text-[var(--night-700)]' : 'bg-[var(--night-400)] text-[var(--night-ink)]'}`}
        >
          {p.avatarUrl ? (
            <img src={p.avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="text-[84px] font-bold">{nameOf(p).slice(0, 1)}</span>
          )}
        </div>
        <div className="mt-2 truncate text-[42px] leading-[58px] font-bold">{nameOf(p)}</div>
        <div className="flex h-[38px] items-center justify-center gap-2 text-[29px] font-bold opacity-85">
          {p.isBot && (
            <>
              <Bot size={30} strokeWidth={2.6} />
              {p.level ? levelName(p.level) : t('كمبيوتر')}
            </>
          )}
        </div>
      </div>
    );
  };
  const band = (side: 'us' | 'them', seats: Seat[]) => (
    <div className={`vs-band vs-band-${side} ${side === 'us' ? 'team-us' : 'team-them'}`}>
      <div className="flex items-center justify-center gap-10 land:gap-24">{seats.map((s, i) => face(s, side, 130 + i * 60))}</div>
    </div>
  );

  return (
    <div
      data-testid="vs-intro-overlay"
      onClick={() => onCompleteRef.current()}
      className="absolute inset-y-0 -inset-x-[2000px] z-50 flex flex-col items-stretch justify-center bg-black/55 cursor-pointer"
      title={t('اضغط للتخطي')}
    >
      {band('them', themSeats)}
      <div className="relative z-10 h-0">
        <div ref={vsTextRef} className="absolute left-1/2 top-0 -ms-[105px] -mt-[105px] flex h-[210px] w-[210px] items-center justify-center">
          <span className="vs-tile" />
          <span className="relative text-[88px] leading-none font-bold text-[var(--night-700)]">{t('ضد')}</span>
        </div>
      </div>
      {band('us', usSeats)}
    </div>
  );
};
