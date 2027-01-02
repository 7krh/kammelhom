import React, { useEffect, useRef } from 'react';
import { Bot } from '../Icons';
import { ClientMatchView, Seat, teamOf } from '@kammelhom/engine';
import { VS_INTRO_MS } from '../../animations/cardMotion';
import { CardBack } from '../cards/PlayingCard';
import { versusUrl } from '../cards/cardAssets';
import { dir, levelName, nameOf, t } from '../../i18n';
import { useSettings } from '../../settings';

/** It leaves as long as every window does (modals/Leaving), and is gone when the first card flies */
const LEAVE_MS = 150;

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

  const { look } = useSettings();
  const viewer = match.viewerSeat;
  const myTeam = teamOf(viewer);

  const usSeats: Seat[] = ([0, 1, 2, 3] as Seat[]).filter((s) => teamOf(s) === myTeam);
  const themSeats: Seat[] = ([0, 1, 2, 3] as Seat[]).filter((s) => teamOf(s) !== myTeam);

  useEffect(() => {
    const id = window.setTimeout(() => onCompleteRef.current(), VS_INTRO_MS - LEAVE_MS);
    return () => window.clearTimeout(id);
  }, []);

  // A plain function, not a component: a component made here would restart on every update
  const plate = (seat: Seat, side: 'us' | 'them', delayMs: number) => {
    const p = match.players[seat];
    return (
      <div
        key={seat}
        dir={dir()}
        className={`vs-plate vs-plate-${side} relative flex h-[176px] w-[470px] items-center gap-5 px-[30px]`}
        style={{ animationDelay: `${delayMs}ms` }}
      >
        <div className="relative h-[128px] w-[128px] shrink-0">
          <CardBack className="absolute -top-1 -start-3 -rotate-12 rounded-lg" style={{ width: '84px', height: '124px' }} />
          <div
            className={`seat-face absolute inset-0 flex items-center justify-center overflow-hidden rounded-full border-5 border-[var(--line)] ${side === 'us' ? 'team-us' : 'team-them'}`}
          >
            {p.avatarUrl ? (
              <img src={p.avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-[60px] font-bold">{nameOf(p).slice(0, 1)}</span>
            )}
            <span className="face-ring" aria-hidden="true" />
          </div>
        </div>
        <div className="min-w-0 flex-1 text-start">
          {/* As wide as the name, so it stands beside the face in either script and is cut at its own end */}
          <div dir="auto" className="w-fit max-w-full truncate text-[42px] leading-[58px] font-bold">{nameOf(p)}</div>
          {p.isBot && (
            <div className="flex items-center gap-2 text-[29px] leading-[38px] font-bold text-[#664518]">
              <Bot size={30} strokeWidth={2.6} className="shrink-0" />
              {p.level ? levelName(p.level) : t('كمبيوتر')}
            </div>
          )}
        </div>
      </div>
    );
  };
  const team = (side: 'us' | 'them', seats: Seat[]) => (
    <div className={`vs-team vs-team-${side} relative z-10 flex flex-col items-center gap-3`}>
      <div className={`vs-name rounded-xl border-5 border-[var(--line)] px-7 text-[32px] leading-[50px] font-bold ${side === 'us' ? 'team-us' : 'team-them'}`}>
        {side === 'us' ? t('فريقنا (لنا)') : t('الخصم (لهم)')}
      </div>
      <div className="flex items-center justify-center gap-6">{seats.map((s, i) => plate(s, side, side === 'us' ? i * 40 : 100 - i * 40))}</div>
    </div>
  );

  return (
    <div
      data-testid="vs-intro-overlay"
      onClick={() => onCompleteRef.current()}
      className="vs-intro absolute inset-y-0 -inset-x-[2000px] z-50 flex flex-col items-center justify-center gap-4 cursor-pointer land:gap-0"
      title={t('اضغط للتخطي')}
    >
      {team('us', usSeats)}
      <div className="vs-word relative z-20 flex h-[300px] w-[300px] shrink-0 items-center justify-center land:h-[190px]">
        <span className="vs-dust" />
        <div className="vs-badge">
          {t('ضد')}
          {look === 'camp' && <img src={versusUrl()} alt="" fetchPriority="high" draggable={false} />}
        </div>
      </div>
      {team('them', themSeats)}
    </div>
  );
};
