import React, { useEffect, useRef } from 'react';
import { Bot } from 'lucide-react';
import { ClientMatchView, Seat, teamOf } from '@kammelhom/engine';
import { VS_INTRO_MS } from '../../animations/cardMotion';
import { useMotion } from '../../animations/useMotion';
import { CardBack } from '../cards/PlayingCard';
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
  const plate = (seat: Seat, side: 'us' | 'them', delayMs: number) => {
    const p = match.players[seat];
    return (
      <div
        key={seat}
        dir={dir()}
        className={`vs-plate vs-plate-${side} seat-plate relative flex w-[470px] items-center gap-5 rounded-[28px] border-6 px-6 py-5`}
        style={{ animationDelay: `${delayMs}ms` }}
      >
        <div className="relative h-[128px] w-[128px] shrink-0">
          <CardBack className="absolute -top-1 -start-3 -rotate-12 rounded-lg" style={{ width: '84px', height: '124px' }} />
          <div
            className={`absolute inset-0 flex items-center justify-center overflow-hidden rounded-full border-5 border-[var(--line)] ${side === 'us' ? 'team-us' : 'team-them'}`}
          >
            {p.avatarUrl ? (
              <img src={p.avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-[60px] font-bold">{nameOf(p).slice(0, 1)}</span>
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 text-start">
          <div dir="auto" className="truncate text-[42px] leading-[58px] font-bold">{nameOf(p)}</div>
          {p.isBot && (
            <div className="flex items-center gap-2 text-[29px] leading-[38px] font-bold text-[#7a5a2c]">
              <Bot size={30} strokeWidth={2.6} className="shrink-0" />
              {p.level ? levelName(p.level) : t('كمبيوتر')}
            </div>
          )}
        </div>
      </div>
    );
  };
  const team = (side: 'us' | 'them', seats: Seat[]) => (
    <div className="relative z-10 flex flex-col items-center gap-3">
      <div className={`vs-name rounded-xl border-5 border-[var(--line)] px-7 text-[32px] leading-[50px] font-bold ${side === 'us' ? 'team-us' : 'team-them'}`}>
        {side === 'us' ? t('فريقنا (لنا)') : t('الخصم (لهم)')}
      </div>
      <div className="flex items-center justify-center gap-6">{seats.map((s, i) => plate(s, side, i * 90))}</div>
    </div>
  );

  return (
    <div
      data-testid="vs-intro-overlay"
      onClick={() => onCompleteRef.current()}
      className="vs-intro absolute inset-y-0 -inset-x-[2000px] z-50 flex flex-col items-center justify-center gap-4 bg-black/60 cursor-pointer land:gap-0"
      title={t('اضغط للتخطي')}
    >
      {team('us', usSeats)}
      <div ref={vsTextRef} className="relative flex h-[300px] w-[300px] shrink-0 items-center justify-center land:h-[190px]">
        <span className="vs-rays" />
        <span className="shout relative text-[150px] land:text-[120px]">{t('ضد')}</span>
      </div>
      {team('them', themSeats)}
    </div>
  );
};
