import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SUIT_SYMBOLS } from '@kammelhom/engine';
import { Tufts } from '../../animations/Tufts';
import { SETTLE_MS, throwFrames } from '../../animations/cardMotion';
import { isCalm, useCalm } from '../../animations/useMotion';
import { dir, t } from '../../i18n';
import { PlayingCard, lampOn } from '../cards/PlayingCard';
import { RotateCcw } from '../Icons';
import { Rug } from '../table/Rug';
import { SEAL_WORDS, Seal } from '../table/Seal';
import type { TablePosition } from '../table/ThrownCard';
import { CARD_W, CardPiece, LESSONS, LESSON_H, LESSON_W, Lesson, PlatePiece, Spot, lengthOf } from './lessons';

const CARD_H = Math.round((CARD_W * 304) / 205);
const HIT_MS = 334;
const PLATE_MS = 410;
const PLATE_HIT = 0.61;
const LEAVE_MS = 150;

const at = ({ x, y, r = 0, s = 1 }: Spot): string => `translate(${x}px, ${y}px) rotate(${r}deg) scale(${s})`;

/** What lies on the rug goes on to its next places. */
function moveOn(el: HTMLElement, { to, moves = [] }: CardPiece | PlatePiece): Animation[] {
  let from: Spot = to;
  return moves.map((move) => {
    const next = { r: from.r, ...move };
    const frames = [{ transform: at(from), opacity: 1 }, { transform: at(next), opacity: move.gone ? 0 : 1, easing: 'linear' }];
    if (move.gone) frames.splice(1, 0, { transform: at(next), opacity: 1, offset: 0.75 } as (typeof frames)[number]);
    from = next;
    return el.animate(frames, { duration: 280, delay: move.at, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' });
  });
}

/** The same throw as at the table. */
const LessonCard: React.FC<{ piece: CardPiece }> = ({ piece }) => {
  const place = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const { to, from, held, shadeAt, turnsUp } = piece;
  const lies = held && to === from;

  useLayoutEffect(() => {
    const runs = moveOn(place.current!, piece);
    if (!lies && piece.at >= 0) {
      const size = to.s ?? 1;
      const a = (-(to.r ?? 0) * Math.PI) / 180;
      const dx = (from.x - to.x) / size;
      const dy = (from.y - to.y) / size;
      // The place is turned already, so the way there is turned back
      const way = { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
      const { ms, ...frames } = throwFrames(way, (from.s ?? 1) / size, (from.r ?? 0) - (to.r ?? 0), HIT_MS, HIT_MS + SETTLE_MS, isCalm(), 0.22);
      if (!held) Object.assign(frames.card[0], { opacity: 0 });
      Object.assign(frames.card[1], { opacity: 1 });
      const time = { duration: ms, delay: piece.at, fill: 'backwards' as const };
      runs.push(card.current!.animate(frames.card, time), shadow.current!.animate(frames.shadow, time), shade.current!.animate(frames.shade, time));
    }
    return () => runs.forEach((run) => run.cancel());
  }, []);

  const box = { left: -CARD_W / 2, top: -CARD_H / 2, width: CARD_W, height: CARD_H };
  const late = { '--late': `${piece.at + 40}ms`, '--shut': `${shadeAt ?? 0}ms` } as React.CSSProperties;
  return (
    <div ref={place} className="lesson-piece" data-shut={shadeAt !== undefined || undefined} style={{ transform: at(to), zIndex: piece.z, ...lampOn(to.r ?? 0), ...late }}>
      <div ref={shadow}>
        {!lies && <div className="lesson-shadow" style={box} />}
      </div>
      <div ref={card}>
        <div className={`absolute ${turnsUp ? 'lesson-turns' : ''}`} style={box}>
          <PlayingCard card={piece.card ?? undefined} faceDown={!piece.card} small flipOnEnter={turnsUp} dimmed={piece.card ? false : undefined} style={{ width: CARD_W, height: CARD_H, borderRadius: 8 }} />
        </div>
        <div ref={shade} className="thrown-shade absolute opacity-0" style={box} />
      </div>
    </div>
  );
};

/** A wooden seal, a leather plate, a piece of bone with a number or a wax seal: it falls on the rug like at the table. */
const LessonPlate: React.FC<{ piece: PlatePiece }> = ({ piece }) => {
  const place = useRef<HTMLDivElement>(null);
  const plate = useRef<HTMLDivElement>(null);
  const { look, word, suit, num, to, from = to } = piece;

  useLayoutEffect(() => {
    const runs = moveOn(place.current!, piece);
    if (piece.at >= 0) {
      const time = { delay: piece.at, fill: 'backwards' as const };
      const size = to.s ?? 1;
      const way = (part: number) => `translate(${((from.x - to.x) * part) / size}px, ${((from.y - to.y) * part) / size}px)`;
      runs.push(
        isCalm()
          ? plate.current!.animate([{ opacity: 0 }, { opacity: 1 }], { ...time, duration: 120, delay: piece.at + PLATE_MS * PLATE_HIT })
          : plate.current!.animate(
              [
                { opacity: 0, transform: `${way(0.5)} scale(0.6)`, easing: 'ease-out' },
                { opacity: 1, transform: `${way(0.2)} scale(1.5) rotate(-5deg)`, offset: PLATE_HIT * 0.6, easing: 'cubic-bezier(0.6, 0, 1, 0.6)' },
                { opacity: 1, transform: 'scale(0.92)', offset: PLATE_HIT, easing: 'ease-out' },
                { opacity: 1, transform: 'scale(1.04)', offset: 0.8, easing: 'ease-in-out' },
                { opacity: 1, transform: 'none' },
              ],
              { ...time, duration: PLATE_MS }
            )
      );
    }
    return () => runs.forEach((run) => run.cancel());
  }, []);

  const red = suit === 'hearts' || suit === 'diamonds' || undefined;
  return (
    <div ref={place} className="lesson-piece" style={{ transform: at(to), zIndex: 200 }}>
      {piece.burst && <Tufts count={8} delayMs={piece.at + PLATE_MS * PLATE_HIT} />}
      <div ref={plate}>
        {look === 'double' ? (
          <div className="double-place">
            <div className="double-shadow" />
            <div dir={dir()} data-level={2} className="double-plate"><span>{t(word!)}</span></div>
          </div>
        ) : look === 'right' || look === 'wrong' ? (
          <i className="lesson-wax" data-answer={look} />
        ) : look === 'bone' ? (
          <span className="seal-suit lesson-bone" data-long={num!.length > 2 || undefined}>{num}</span>
        ) : look === 'dealer' ? (
          <span className="lesson-dealer" dir={dir()}>{t(word!)}</span>
        ) : (
          <>
            <i className="seal-shadow" data-seal={look} />
            {word === SEAL_WORDS[look] && !num ? (
              <Seal look={look} suit={suit} />
            ) : (
              <div dir={dir()} data-seal={look} data-only={!word || undefined} className="seal">
                {word && <span>{t(word)}</span>}
                {(suit || num) && <span className={word ? 'seal-suit' : ''} data-num={num ? '' : undefined} data-red={red}>{suit ? SUIT_SYMBOLS[suit] : num}</span>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

const PLACES: TablePosition[] = ['bottom', 'right', 'top', 'left'];

const Scene: React.FC<{ lesson: Lesson }> = ({ lesson }) => (
  <>
    {lesson.pieces.map((piece, i) => (piece.kind === 'card' ? <LessonCard key={i} piece={piece} /> : <LessonPlate key={i} piece={piece} />))}
  </>
);

/** A small rug seen from above that acts out the row being read, once. `now` is the name of that row. */
export const LessonRug: React.FC<{ now: string }> = ({ now }) => {
  const ref = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const [size, setSize] = useState(0);
  const [shown, setShown] = useState({ name: now, run: 0 });
  const lesson = useMemo(() => LESSONS[shown.name](), [shown]);

  useLayoutEffect(() => {
    const el = ref.current!;
    const fit = () => setSize(Math.min(el.clientWidth / LESSON_W, el.clientHeight / LESSON_H));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Rows that only pass by are not acted out
  const leaving = now !== shown.name;
  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(() => setShown({ name: now, run: 0 }), LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [now]);

  return (
    <div ref={ref} className="lesson" data-calm={calm || undefined} data-testid="howto-example" data-lesson-shown={shown.name}>
      <div className="lesson-world" aria-hidden="true" dir="ltr" style={{ scale: size }}>
        <div className="lesson-camera" data-far={lesson.far || undefined}>
          <i className="lesson-sand" />
          <Rug className="lesson-rug" />
          {/* Under the cushions */}
          {!leaving && lesson.lights?.map(([seat, ms], i) => (
            <i key={`${shown.name}-${shown.run}-${i}`} className="lesson-light" data-seat={seat} style={{ animationDelay: `${ms}ms` }} />
          ))}
          {PLACES.map((seat) => <i key={seat} className="lesson-seat" data-seat={seat} />)}
          <div key={`${shown.name}-${shown.run}`} className="lesson-scene" data-leaving-scene={leaving || undefined}>
            {size > 0 && <Scene lesson={lesson} />}
          </div>
        </div>
      </div>
      <button
        key={`${shown.name}-${shown.run}`}
        type="button"
        aria-label={t('أعد المثال')}
        onClick={() => setShown({ name: now, run: shown.run + 1 })}
        className="lesson-again cursor-pointer"
      >
        <span style={{ animationDelay: `${lengthOf(lesson)}ms` }}><RotateCcw className="w-5 h-5" /></span>
      </button>
    </div>
  );
};
