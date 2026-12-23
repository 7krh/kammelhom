import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, ClientMatchView, Seat } from '@kammelhom/engine';
import { SAWA_LOOK_MS, Vec } from '../../animations/cardMotion';
import { useMotion } from '../../animations/useMotion';
import { StageRegion } from '../../layout/stageAdapter';
import { dir, t } from '../../i18n';
import { PICK_UP_MS, RugPuff, THROW_HIT, THROW_MS, TablePosition, ThrownCard, handTop, scatter, seatPoint } from './ThrownCard';

const CARD_GAP_MS = 55;

export interface SawaShow {
  key: string;
  caller: Seat;
  hands: Partial<Record<Seat, Card[]>>;
  /** The caller gathers the cards; the scores come right after. */
  gathering: boolean;
}

const isOver = (match: ClientMatchView) => match.phase === 'round_over' || match.phase === 'match_over';

/** What a Sawa puts on the rug, kept there until its cards are gathered even when the round is already over. */
export function useSawaShow(match: ClientMatchView): SawaShow | null {
  const [ending, setEnding] = useState<SawaShow | null>(null);
  const before = useRef(match);
  const { round } = match;
  const key = `${match.roomId}-${round?.dealNumber}`;

  const pending: SawaShow | null =
    match.phase === 'sawa_pending' && round?.pendingSawa
      ? { key, caller: round.pendingSawa.seat, hands: round.revealedHands, gathering: false }
      : null;
  const lastPending = useRef<SawaShow | null>(null);
  if (pending) lastPending.current = pending;

  useLayoutEffect(() => {
    const was = before.current;
    before.current = match;
    if (!isOver(match)) {
      setEnding(null);
      return;
    }
    if (isOver(was) || !round || was.round?.dealNumber !== round.dealNumber) return;
    if (was.phase === 'sawa_pending' && lastPending.current) {
      setEnding({ ...lastPending.current, gathering: true });
      return;
    }
    // Limited mode: the tricks that appeared together are the hand that was thrown
    const swept = round.completedTricks.slice(was.round.completedTricks.length);
    if (was.phase !== 'playing' || swept.length === 0) return;
    const caller = swept[0].winnerSeat;
    const cards = swept.map((trick) => trick.plays.find((p) => p.seat === caller)!.card).reverse();
    setEnding({ key, caller, hands: { [caller]: cards }, gathering: false });
  }, [match]);

  useEffect(() => {
    if (!ending) return;
    const id = window.setTimeout(
      () => setEnding(ending.gathering ? null : { ...ending, gathering: true }),
      ending.gathering ? PICK_UP_MS : SAWA_LOOK_MS
    );
    return () => window.clearTimeout(id);
  }, [ending]);

  return pending ?? ending;
}

interface Lay {
  x: number;
  y: number;
  width: number;
  step: number;
  /** Side players' cards lie sideways where there is no room for a row. */
  sideways: 0 | 90 | -90;
}

/** The caller's hand takes the middle of the rug. */
function callerLay(region: StageRegion, count: number): Lay {
  const phone = region.mode === 'phone';
  const width = count > 5 ? (phone ? 158 : 148) : phone ? 184 : 166;
  const room = phone ? 600 : 640;
  return {
    x: region.playgroundCenterX,
    y: region.playgroundCenterY + (phone ? 0 : 18),
    width,
    step: Math.min(width * 0.62, (room - width) / Math.max(1, count - 1)),
    sideways: 0,
  };
}

/** Everyone else's cards turn up in front of them, smaller. */
function otherLay(region: StageRegion, position: TablePosition, count: number): Lay {
  const { playgroundCenterX: cx, playgroundCenterY: cy, rugHeight, canvasW, mode } = region;
  const left = position === 'left';
  if (mode === 'landscape') {
    const small = { width: 78, step: Math.min(36, 220 / Math.max(1, count - 1)) };
    if (position === 'top') return { ...small, x: cx - 270, y: region.topbarHeight + 72, sideways: 0 };
    return { ...small, x: left ? cx - 448 : cx + 448, y: cy - 14, sideways: left ? 90 : -90 };
  }
  const width = 96;
  const step = Math.min(44, 300 / Math.max(1, count - 1));
  if (position === 'top') return { x: cx, y: cy - rugHeight / 2 + 64, width, step, sideways: 0 };
  if (mode === 'phone') {
    const y = Math.min(region.sideSeatY + 333, handTop(region) - 75);
    return { x: left ? 210 : canvasW - 210, y, width, step, sideways: 0 };
  }
  return { x: left ? cx - 392 : cx + 392, y: cy, width, step, sideways: left ? 90 : -90 };
}

interface SawaThrowProps {
  show: SawaShow;
  viewerSeat: Seat;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => TablePosition;
}

/** Sawa: the caller throws the whole hand on the rug, and the others turn theirs up to be checked. */
export const SawaThrow: React.FC<SawaThrowProps> = ({ show, viewerSeat, region, getRelativePosition }) => {
  const callerCards = show.hands[show.caller] ?? [];
  const lastHit = (callerCards.length - 1) * CARD_GAP_MS + THROW_MS * THROW_HIT;
  const [hit, setHit] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setHit(true), lastHit);
    return () => window.clearTimeout(id);
  }, []);
  const wordRef = useMotion('sawaWord', hit);
  const home = seatPoint(region, getRelativePosition(show.caller));

  const layOut = (seat: Seat) => {
    const isCaller = seat === show.caller;
    const position = getRelativePosition(seat);
    const cards = show.hands[seat] ?? [];
    // The viewer's own cards stay in the dock unless they are the ones thrown
    if (cards.length === 0 || (!isCaller && seat === viewerSeat)) return null;
    const lay = isCaller ? callerLay(region, cards.length) : otherLay(region, position, cards.length);
    const seatAt = seatPoint(region, position);
    const mid = (cards.length - 1) / 2;
    const own = seat === viewerSeat;
    const handStep = Math.min(region.handCardW * 0.57, (region.handWidth - 56 - region.handCardW) / Math.max(1, mid * 2));
    return cards.map((card, i) => {
      const o = i - mid;
      const off = scatter(card.id);
      const along = o * lay.step;
      const from: Vec = own ? { x: seatAt.x + o * handStep, y: seatAt.y - 40 } : seatAt;
      return (
        <ThrownCard
          key={card.id}
          card={card}
          x={lay.x + (lay.sideways ? 0 : along) + (isCaller ? off.x : 0)}
          y={lay.y + (lay.sideways ? along * Math.sign(lay.sideways) : o * o * (isCaller ? 3 : 1)) + (isCaller ? off.y * 2 : 0)}
          rot={lay.sideways + o * (isCaller ? 3.5 : 2) + (isCaller ? off.rot * 1.4 : 0)}
          width={lay.width}
          from={from}
          fromScale={own ? region.handCardW / lay.width : 0.5}
          delayMs={isCaller ? i * CARD_GAP_MS : lastHit + 160 + i * 25}
          zIndex={(isCaller ? 40 : 0) + i}
          turnsUp={!own}
          pickUpTo={show.gathering ? home : null}
        />
      );
    });
  };

  const middle = callerLay(region, callerCards.length);
  return (
    <div dir="ltr" data-testid="sawa-throw" className="pointer-events-none absolute left-0 top-0 z-[32]">
      <RugPuff x={middle.x} y={middle.y} width={820} delayMs={lastHit} />
      {([0, 1, 2, 3] as Seat[]).map((seat) => (
        <React.Fragment key={seat}>{layOut(seat)}</React.Fragment>
      ))}
      {hit && !show.gathering && (
        <div className="absolute z-[60]" style={{ left: middle.x, top: middle.y }}>
          <div className="absolute -translate-x-1/2 -translate-y-1/2">
            <div ref={wordRef} dir={dir()} className="shout whitespace-nowrap text-[150px]">{t('سوا!')}</div>
          </div>
        </div>
      )}
    </div>
  );
};
