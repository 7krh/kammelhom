import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ClientMatchView, SUIT_SYMBOLS, Seat, Suit } from '@kammelhom/engine';
import { Burst } from '../../animations/Burst';
import { isCalm } from '../../animations/useMotion';
import { StageRegion } from '../../layout/stageAdapter';
import { dir, t } from '../../i18n';
import { TablePosition, seatPoint } from './ThrownCard';

const STAMP_MS = 1250;
const QAHWA_MS = 1900;
/** When it hits the rug, as a part of the time above. */
const HIT = 0.2;

interface Stamp {
  key: string;
  word: string;
  suit: Suit | null;
  look: 'buy' | 'double' | 'qahwa';
  from: Seat;
  to: Seat;
}

const DOUBLES = { 2: 'دبل', 3: 'ثري', 4: 'فور', gahwa: 'قهوة' } as const;

/** What was just bought or doubled. Null until the suit of a second-round Hokm is named. */
function stampOf({ round }: ClientMatchView): Stamp | null {
  if (!round?.mode || round.buyerSeat === null || (round.mode === 'hokm' && !round.trumpSuit)) return null;
  const { mode, doubleLevel, buyerSeat, ashkalUsed, trumpSuit } = round;
  const key = `${round.dealNumber}-${mode}-${doubleLevel}-${ashkalUsed}`;
  if (doubleLevel === 1) {
    return {
      key,
      word: ashkalUsed ? 'أشكل' : mode === 'sun' ? 'صن' : 'حكم',
      suit: mode === 'hokm' ? trumpSuit : null,
      look: 'buy',
      from: buyerSeat,
      to: buyerSeat,
    };
  }
  // The doubling side and the buyer take turns
  const byBuyer = doubleLevel === 3 || doubleLevel === 'gahwa';
  return {
    key,
    word: DOUBLES[doubleLevel],
    suit: null,
    look: doubleLevel === 'gahwa' ? 'qahwa' : 'double',
    from: byBuyer ? buyerSeat : (round.doublerSeat ?? buyerSeat),
    to: buyerSeat,
  };
}

/** The pot pours one cup. */
const Dallah: React.FC = () => (
  <svg viewBox="0 0 168 116" className="h-[190px] w-[275px]" aria-hidden="true" stroke="#140d08" strokeWidth="5" strokeLinejoin="round">
    <g className="dallah-pot">
      <path d="M38 58C12 50 8 92 34 94" fill="none" strokeWidth="9" strokeLinecap="round" />
      <path d="M70 66c18-4 20-22 40-30l-10-6C82 36 80 50 64 54z" fill="#3f342a" />
      <path d="M38 52C22 64 20 98 34 106h42c14-8 12-42-4-54z" fill="#3f342a" />
      <path d="M41 53l5-20h20l5 20z" fill="#5a4b3c" />
      <path d="M42 33q14-20 28 0z" fill="#3f342a" />
      <circle cx="56" cy="15" r="5" fill="#f8ebcf" />
      <path d="M55 66l13 14-13 14-13-14z" fill="#f8ebcf" strokeWidth="3" />
      <path d="M55 74l6 6-6 6-6-6z" fill="#b5362d" stroke="none" />
    </g>
    <path className="dallah-stream" d="M126 52v34" fill="none" stroke="#5a3413" strokeWidth="6" strokeLinecap="round" />
    <path d="M108 82h38l-6 24h-26z" fill="#f8ebcf" />
    <path d="M113 92h28" stroke="#b5362d" strokeWidth="4" />
  </svg>
);

const StampShow: React.FC<{ stamp: Stamp; region: StageRegion; at: (seat: Seat) => TablePosition; onDone: () => void }> = ({
  stamp,
  region,
  at,
  onDone,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const isQahwa = stamp.look === 'qahwa';
  const ms = isQahwa ? QAHWA_MS : STAMP_MS;
  const scale = Math.max(0.68, region.playgroundScale);
  const x = region.playgroundCenterX;
  // Low enough to leave the top of the card on offer in sight
  const y = region.playgroundCenterY + (isQahwa ? 0 : 130 * region.playgroundScale);

  useLayoutEffect(() => {
    const way = (seat: Seat, part: number) => {
      const p = seatPoint(region, at(seat));
      return `translate(${((p.x - x) * part) / scale}px, ${((p.y - y) * part) / scale}px)`;
    };
    const lie = `rotate(${isQahwa ? 0 : -5}deg)`;
    const frames: Keyframe[] = isCalm()
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
      : [
          { opacity: 0, transform: `${way(stamp.from, 0.6)} scale(0.6) ${lie}`, easing: 'ease-out' },
          { opacity: 1, transform: `${way(stamp.from, 0.2)} scale(${isQahwa ? 1.35 : 1.75}) rotate(-11deg)`, offset: HIT * 0.6, easing: 'cubic-bezier(0.6, 0, 1, 0.7)' },
          { opacity: 1, transform: `scale(0.9) ${lie}`, offset: HIT, easing: 'ease-out' },
          { opacity: 1, transform: `scale(1.04) ${lie}`, offset: HIT + 0.07, easing: 'ease-in-out' },
          { opacity: 1, transform: `scale(1) ${lie}`, offset: HIT + 0.13 },
          { opacity: 1, transform: `scale(1) ${lie}`, offset: 0.82, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)' },
          { opacity: 0, transform: `${way(stamp.to, 0.9)} scale(0.3) rotate(0deg)` },
        ];
    const anim = ref.current!.animate(frames, { duration: ms, fill: 'both' });
    return () => anim.cancel();
  }, []);

  useEffect(() => {
    const id = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(id);
  }, []);

  const isRed = stamp.suit === 'hearts' || stamp.suit === 'diamonds';
  return (
    <div className="pointer-events-none absolute z-[35]" style={{ left: x, top: y, scale }} data-testid="contract-stamp">
      {isQahwa ? (
        <Burst count={14} from={120} to={390} size={52} delayMs={ms * HIT} />
      ) : (
        <Burst count={8} from={90} to={230} size={24} delayMs={ms * HIT} />
      )}
      <div ref={ref} className="absolute">
        <div dir={dir()} data-look={stamp.look} className="contract-stamp">
          {isQahwa && <Dallah />}
          <span className="flex items-center gap-5">
            {t(stamp.word)}
            {stamp.suit && <span className={isRed ? 'text-red-600' : ''}>{SUIT_SYMBOLS[stamp.suit]}</span>}
          </span>
        </div>
      </div>
    </div>
  );
};

/** Every buy and every double lands on the rug like a stamp, then goes to the buyer's seat. */
export const ContractStamp: React.FC<{
  match: ClientMatchView;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => TablePosition;
}> = ({ match, region, getRelativePosition }) => {
  const now = stampOf(match);
  const seen = useRef(now?.key);
  const [shown, setShown] = useState<Stamp | null>(null);

  useEffect(() => {
    if (seen.current === now?.key) return;
    seen.current = now?.key;
    if (now && (match.phase === 'playing' || match.phase === 'doubling' || match.phase.startsWith('bidding'))) setShown(now);
  }, [now?.key]);

  return shown && <StampShow key={shown.key} stamp={shown} region={region} at={getRelativePosition} onDone={() => setShown(null)} />;
};
