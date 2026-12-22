import React, { useEffect, useRef } from 'react';
import { ClientMatchView, Seat, teamOf } from '@kammelhom/engine';
import { VS_INTRO_MS } from '../../animations/cardMotion';
import { useMotion } from '../../animations/useMotion';
import { CardBack } from '../cards/PlayingCard';
import { dir, nameOf, t } from '../../i18n';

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

  const PlayerSlot: React.FC<{ seat: Seat; side: 'us' | 'them'; delayMs: number }> = ({
    seat,
    side,
    delayMs,
  }) => {
    const p = match.players[seat];
    return (
      <div
        dir={dir()}
        className={[
          'relative flex items-center gap-4 seat-plate rounded-3xl px-6 py-4 shadow-2xl w-[360px]',
          side === 'us' ? 'animate-vs-enter-right' : 'animate-vs-enter-left',
        ].join(' ')}
        style={{ animationDelay: `${delayMs}ms` }}
      >
        <CardBack
          className="-rotate-12 shrink-0"
          style={{ width: '58px', height: '86px' }}
        />
        <div className="w-[74px] h-[74px] rounded-full border-3 border-white bg-slate-200 overflow-hidden flex items-center justify-center shrink-0 shadow">
          {p.avatarUrl ? (
            <img src={p.avatarUrl} alt={p.name} className="w-full h-full object-cover" />
          ) : (
            <span className="text-[32px] font-black text-slate-700">{nameOf(p).slice(0, 1)}</span>
          )}
        </div>
        <div className="text-right min-w-0">
          <div className="text-[20px] font-black text-[#5c3d18]">
            {side === 'us' ? t('فريقنا (لنا)') : t('الخصم (لهم)')}
          </div>
          <div className="text-[28px] font-black text-slate-900 truncate">
            {nameOf(p)}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="vs-intro-overlay"
      onClick={() => onCompleteRef.current()}
      className="absolute inset-y-0 -inset-x-[2000px] z-50 bg-black/55 flex items-center justify-center p-10 cursor-pointer"
      title={t('اضغط للتخطي')}
    >
      <div className="relative flex flex-col items-center justify-center gap-8">
        <div className="flex items-center justify-center gap-6 flex-wrap">
          {usSeats.map((s, idx) => (
            <PlayerSlot key={s} seat={s} side="us" delayMs={idx * 100} />
          ))}
        </div>

        <div
          ref={vsTextRef}
          className="relative flex items-center justify-center w-[280px] h-[220px] shrink-0"
        >
          <img
            src="/assets/fx/halo-shine.webp"
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-contain animate-spin-slow opacity-90 mix-blend-screen"
          />
          <img
            src="/assets/fx/star-glow.webp"
            alt=""
            draggable={false}
            className="absolute -top-3 -right-3 w-20 h-20 object-contain animate-pulse"
          />
          <span className="shout relative z-10 text-[130px]">{t('ضد')}</span>
        </div>

        <div className="flex items-center justify-center gap-6 flex-wrap">
          {themSeats.map((s, idx) => (
            <PlayerSlot key={s} seat={s} side="them" delayMs={idx * 100} />
          ))}
        </div>
      </div>
    </div>
  );
};
