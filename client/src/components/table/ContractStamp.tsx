import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ClientMatchView, Seat, Suit } from '@kammelhom/engine';
import { Tufts } from '../../animations/Tufts';
import { isCalm } from '../../animations/useMotion';
import { soundEngine } from '../../audio/sounds';
import { StageRegion } from '../../layout/stageAdapter';
import { DoubleLevel, DoubleStamp, usePlatePictures } from './DoubleStamp';
import { useSettings } from '../../settings';
import { Seal, SealLook, sealPictures } from './Seal';
import { TablePosition, seatPoint } from './ThrownCard';

const STAMP_MS = 1250;
/** When it hits the rug, as a part of the time above. */
const HIT = 0.2;

interface Stamp {
  key: string;
  word: string;
  suit: Suit | null;
  /** Null for a buy. */
  double: DoubleLevel | null;
  from: Seat;
  to: Seat;
}

const DOUBLES = { 2: 'دبل', 3: 'ثري', 4: 'فور', gahwa: 'قهوة' } as const;
const DOUBLE_SOUNDS = { 2: 'double', 3: 'triple', 4: 'four', gahwa: 'qahwa' } as const;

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
      double: null,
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
    double: doubleLevel,
    from: byBuyer ? buyerSeat : (round.doublerSeat ?? buyerSeat),
    to: buyerSeat,
  };
}

const sealOf = ({ word, suit }: Stamp): SealLook => (suit ? 'hokm' : word === 'صن' ? 'sun' : 'ashkal');

/** Fetched before anybody buys, so the first seal does not land empty. */
function useSealPictures(): void {
  const { look } = useSettings();
  useEffect(() => {
    for (const src of sealPictures()) new Image().src = src;
  }, [look]);
}

/** How much further the long seals throw the yarn sideways. */
const WIDER = { sun: 0, ashkal: 16, hokm: 20 };

const SealShow: React.FC<{ stamp: Stamp; region: StageRegion; at: (seat: Seat) => TablePosition; onDone: () => void }> = ({
  stamp,
  region,
  at,
  onDone,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const scale = Math.max(0.68, region.playgroundScale);
  const x = region.playgroundCenterX;
  // Low enough to leave the top of the card on offer in sight
  const y = region.playgroundCenterY + 130 * region.playgroundScale;

  useLayoutEffect(() => {
    const from = seatPoint(region, at(stamp.from));
    /** Part of the way to the seat, how large, how it lies, how far its shadow is (0 on the rug), and how it leans in the air. */
    const pose = (part: number, size: number, turn: number, high = 0, lean = 0) => {
      const dx = ((from.x - x) * part) / scale;
      const dy = ((from.y - y) * part) / scale;
      const after = `scale(${size}) rotate(${turn}deg)`;
      return { seal: `translate(${dx}px, ${dy}px) perspective(1100px) rotateX(${lean}deg) rotateY(${lean * -0.7}deg) ${after}`, shadow: `translate(${dx + 6 + 42 * high}px, ${dy + 8 + 64 * high}px) ${after}`, dark: 0.65 - 0.15 * high };
    };
    const steps: [number, number, string, ReturnType<typeof pose>][] = isCalm()
      ? [[0, 0, 'linear', pose(0, 1, -5)], [0.1, 1, 'linear', pose(0, 1, -5)], [0.88, 1, 'linear', pose(0, 1, -5)], [1, 0, 'linear', pose(0, 1, -5)]]
      : [
          [0, 0, 'ease-out', pose(0.6, 0.6, -5, 0.5, 26)],
          [HIT * 0.25, 1, 'ease-out', pose(0.4, 1.15, -9, 0.8, 20)],
          [HIT * 0.6, 1, 'cubic-bezier(0.6, 0, 1, 0.6)', pose(0.2, 1.75, -11, 1, 8)],
          [HIT, 1, 'ease-out', pose(0, 0.92, -5, 0, -4)],
          [HIT + 0.06, 1, 'ease-in-out', pose(0, 1.04, -5, 0.06, 5)],
          [HIT + 0.13, 1, 'linear', pose(0, 1, -5)],
          [0.82, 1, 'cubic-bezier(0.5, 0, 0.8, 0.5)', pose(0, 1, -5)],
          [0.94, 1, 'linear', pose(0.4, 0.68, -2, 0.4, -14)],
          [1, 0, 'linear', pose(0.9, 0.3, 0, 0.2)],
        ];
    const time = { duration: STAMP_MS, fill: 'both' as const };
    const anims = [
      ref.current!.animate(steps.map(([offset, opacity, easing, p]) => ({ offset, opacity, easing, transform: p.seal })), time),
      shadowRef.current!.animate(steps.map(([offset, seen, easing, p]) => ({ offset, opacity: seen * p.dark, easing, transform: p.shadow })), time),
    ];
    return () => anims.forEach((anim) => anim.cancel());
  }, []);

  useEffect(() => {
    const id = window.setTimeout(onDone, STAMP_MS);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="pointer-events-none absolute z-[35]" style={{ left: x, top: y, scale }} data-testid="contract-stamp">
      <i className="seal-dent" data-seal={sealOf(stamp)} style={{ animationDelay: `${STAMP_MS * HIT}ms` }} />
      <Tufts count={8} wider={WIDER[sealOf(stamp)]} delayMs={STAMP_MS * HIT} />
      <div ref={shadowRef} className="absolute">
        <i className="seal-shadow" data-seal={sealOf(stamp)} />
      </div>
      <div ref={ref} className="absolute">
        <Seal look={sealOf(stamp)} suit={stamp.suit} />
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
  usePlatePictures();
  useSealPictures();
  const seen = useRef(now?.key);
  const [shown, setShown] = useState<Stamp | null>(null);

  useEffect(() => {
    if (seen.current === now?.key) return;
    seen.current = now?.key;
    if (now && (match.phase === 'playing' || match.phase === 'doubling' || match.phase.startsWith('bidding'))) {
      setShown(now);
      soundEngine.playStamp(now.double ? DOUBLE_SOUNDS[now.double] : now.suit ? 'hokm' : 'sun');
    }
  }, [now?.key]);

  if (!shown) return null;
  const show = { region, at: getRelativePosition, onDone: () => setShown(null) };
  if (shown.double) return <DoubleStamp key={shown.key} level={shown.double} word={shown.word} from={shown.from} to={shown.to} {...show} />;
  return <SealShow key={shown.key} stamp={shown} {...show} />;
};
