import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Seat } from '@kammelhom/engine';
import { Tufts } from '../../animations/Tufts';
import { isCalm } from '../../animations/useMotion';
import { StageRegion } from '../../layout/stageAdapter';
import { dir, t } from '../../i18n';
import { useSettings } from '../../settings';
import { TablePosition, seatPoint } from './ThrownCard';

export type DoubleLevel = 2 | 3 | 4 | 'gahwa';

/** Each step is a heavier thing: thicker leather, then nails, then brass corners, then the coffee itself. */
const STEPS = {
  2: { ms: 1250, high: 1.85, pieces: 8, dust: 0.35, dim: 0.1, thump: 0 },
  3: { ms: 1250, high: 1.95, pieces: 10, dust: 0.5, dim: 0.15, thump: 0 },
  4: { ms: 1250, high: 2.05, pieces: 12, dust: 0.75, dim: 0.2, thump: 6 },
  gahwa: { ms: 1900, high: 1.5, pieces: 14, dust: 0.75, dim: 0.35, thump: 9 },
} as const;
/** When it hits the rug, as a part of the time above. */
const HIT = 0.2;

const PICTURES = ['x3-nails', 'x4-corners', 'dallah', 'finjan-empty', 'finjan', 'dust'];
/** Fetched before anybody doubles, so the first plate does not land without its brass. */
export function usePlatePictures(): void {
  const { look } = useSettings();
  useEffect(() => {
    if (look === 'clean') return;
    for (const name of [...PICTURES, dir() === 'rtl' ? 'qahwa-ar' : 'qahwa-en']) new Image().src = `assets/look/${name}.webp`;
  }, [look]);
}

/** The same pot and cup, drawn plain for the clean look. */
const PlainDallah: React.FC = () => (
  <svg viewBox="0 0 275 190" className="dallah-plain" aria-hidden="true">
    <path className="dallah-stream" d="M219 94v66" fill="none" stroke="#5a3413" strokeWidth="8" strokeLinecap="round" />
    <g stroke="var(--line)" strokeWidth="6" strokeLinejoin="round">
      <g className="dallah-pot">
        <path d="M66 86C12 66 10 148 62 152" fill="none" strokeWidth="21" strokeLinecap="round" />
        <path d="M66 86C12 66 10 148 62 152" fill="none" stroke="#5f4d3c" strokeWidth="9" strokeLinecap="round" />
        <path d="M128 112c34-4 40-34 84-44l-14-15c-42 8-52 28-80 36z" fill="#5f4d3c" />
        <path d="M70 92c-28 20-34 68-10 88h84c24-20 18-68-10-88z" fill="#47392d" />
        <path d="M74 92l9-31h38l9 31z" fill="#f2bc48" />
        <path d="M78 61q24-36 48 0z" fill="#47392d" />
        <circle cx="102" cy="32" r="9" fill="#f2bc48" />
        <path d="M102 112l20 23-20 23-20-23z" fill="#fff6df" strokeWidth="5" />
      </g>
      <path d="M192 142h56l-9 40h-38z" fill="#fff6df" />
      <path className="dallah-full" d="M199 149h42l-2 8h-38z" fill="#5a3413" stroke="none" />
    </g>
  </svg>
);

/** The pot pours one cup, and it steams. */
const Dallah: React.FC = () => useSettings().look === 'clean' ? <PlainDallah /> : (
  <div className="dallah" aria-hidden="true">
    <i className="dallah-stream" />
    <img src="assets/look/finjan-empty.webp" alt="" className="dallah-cup" />
    <img src="assets/look/finjan.webp" alt="" className="dallah-cup dallah-full" />
    <svg viewBox="0 0 60 90" className="dallah-steam">
      <path d="M22 86c-16-16 12-26 2-44s4-24 6-36" />
      <path d="M40 84c12-14-10-22 0-38s2-18-2-26" />
    </svg>
    <img src="assets/look/dallah.webp" alt="" className="dallah-pot" />
  </div>
);

/** دبل, ثري, فور and قهوة: a plate thrown on the rug by whoever doubled, which then goes to the buyer. */
export const DoubleStamp: React.FC<{
  level: DoubleLevel;
  word: string;
  from: Seat;
  to: Seat;
  region: StageRegion;
  at: (seat: Seat) => TablePosition;
  onDone: () => void;
}> = ({ level, word, from, to, region, at, onDone }) => {
  const way = useRef<HTMLDivElement | null>(null);
  const plate = useRef<HTMLDivElement | null>(null);
  const shadow = useRef<HTMLDivElement | null>(null);
  const dark = useRef<HTMLDivElement | null>(null);
  const { ms, high, pieces, dust, dim, thump } = STEPS[level];
  const coffee = level === 'gahwa';
  const scale = Math.max(0.68, region.playgroundScale);
  const x = region.playgroundCenterX;
  // Low enough to leave the top of the card on offer in sight
  const y = region.playgroundCenterY + (coffee ? 0 : 130 * region.playgroundScale);

  useLayoutEffect(() => {
    const calm = isCalm();
    const move = (el: Element | null | undefined, frames: Keyframe[], timing: KeyframeAnimationOptions = {}) =>
      el?.animate(frames, { duration: ms, fill: 'both', ...timing });
    const toward = (seat: Seat, part: number) => {
      const p = seatPoint(region, at(seat));
      return `translate(${((p.x - x) * part) / scale}px, ${((p.y - y) * part) / scale}px)`;
    };
    const lie = `rotate(${coffee ? 0 : -5}deg)`;
    const drop = 'cubic-bezier(0.6, 0, 1, 0.6)';
    const leave = { offset: 0.82, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)' };
    const runs = calm
      ? [move(way.current, [{ opacity: 0 }, { opacity: 1, offset: 120 / ms }, { opacity: 1, offset: 0.85 }, { opacity: 0 }])]
      : [
          move(way.current, [
            { opacity: 0, transform: toward(from, 0.6), easing: 'ease-out' },
            { opacity: 1, offset: 60 / ms },
            { opacity: 1, transform: toward(from, 0.2), offset: HIT * 0.6, easing: drop },
            { opacity: 1, transform: 'translate(0, 0)', offset: HIT },
            { opacity: 1, transform: 'translate(0, 0)', ...leave },
            { opacity: 0, transform: toward(to, 0.9) },
          ]),
          move(plate.current, [
            { transform: `scale(0.6) ${lie}`, easing: 'ease-out' },
            { transform: `scale(${high}) rotate(-11deg)`, offset: HIT * 0.6, easing: drop },
            { transform: `scale(0.92) ${lie}`, offset: HIT, easing: 'ease-out' },
            { transform: `scale(1.04) ${lie}`, offset: HIT + 0.06, easing: 'ease-in-out' },
            { transform: `scale(1) ${lie}`, offset: HIT + 0.128 },
            { transform: `scale(1) ${lie}`, ...leave },
            { transform: 'scale(0.3) rotate(0deg)' },
          ]),
          // The sun is low: the higher the plate, the further away and the weaker its shadow
          move(shadow.current, [
            { opacity: 0.3, transform: `translate(30px, 24px) scale(0.6) ${lie}`, easing: 'ease-out' },
            { opacity: 0.5, transform: `translate(120px, 96px) scale(${high * 0.9}) rotate(-11deg)`, offset: HIT * 0.6, easing: drop },
            { opacity: 1, transform: `translate(0, 0) scale(0.95) ${lie}`, offset: HIT, easing: 'ease-out' },
            { opacity: 1, transform: `translate(0, 0) scale(1) ${lie}`, offset: HIT + 0.128 },
            { opacity: 1, transform: `translate(0, 0) scale(1) ${lie}`, ...leave },
            { opacity: 0.4, transform: 'translate(30px, 24px) scale(0.3) rotate(0deg)' },
          ]),
          // The ground gives way under the heavy ones
          thump > 0 &&
            move(
              way.current!.closest('.kammelhom-stage')?.querySelector('.rug'),
              [{ transform: 'none', easing: 'ease-out' }, { transform: `translateY(${thump}px)`, offset: 0.2, easing: 'ease-in-out' }, { transform: 'none' }],
              { duration: 200, delay: ms * HIT, fill: 'none' }
            ),
        ];
    const most = calm ? Math.min(dim, 0.2) : dim;
    runs.push(move(dark.current, [{ opacity: 0 }, { opacity: most, offset: HIT * 0.7 }, { opacity: most, offset: 0.78 }, { opacity: 0 }]));
    return () => runs.forEach((run) => run && run.cancel());
  }, []);

  useEffect(() => {
    const id = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <>
      {/* Over the rug and what lies on it; players and buttons stay bright */}
      <div ref={dark} className="double-dark pointer-events-none absolute z-[29]" />
      <div className="pointer-events-none absolute z-[35]" style={{ left: x, top: y, scale }} data-testid="contract-stamp">
        <div className="double-dust" style={{ '--dust': dust, animationDelay: `${ms * HIT}ms` } as React.CSSProperties} data-level={level} />
        <Tufts count={pieces} size={coffee ? 1.45 : 1 + (pieces - 8) * 0.04} wider={coffee ? 40 : 0} delayMs={ms * HIT} />
        <div ref={way} className="absolute">
          <div className="double-place">
            <div ref={shadow} className="double-shadow" />
            <div ref={plate} dir={dir()} data-level={level} className="double-plate">
              {coffee && <Dallah />}
              <span data-word={t(word)}>{t(word)}</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
