import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, ClientMatchView, Seat } from '@kammelhom/engine';
import { SAWA_LOOK_MS, Vec } from '../../animations/cardMotion';
import { StageRegion, frontPoint } from '../../layout/stageAdapter';
import { PICK_UP_MS, RugPuff, THROW_HIT, THROW_MS, TablePosition, ThrownCard, scatter, seatPoint } from './ThrownCard';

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
}

/** Each hand lies in a row in front of its player, the caller's a little larger. */
function layFor(region: StageRegion, position: TablePosition, count: number, isCaller: boolean): Lay {
  const width = region.mode === 'landscape' ? (isCaller ? 88 : 70) : isCaller ? 112 : 74;
  const atSide = position === 'left' || position === 'right';
  // Two rows facing each other share the width of the rug
  const room = isCaller ? (atSide ? 330 : 430) : 236;
  const step = Math.min(width * 0.5, (room - width) / Math.max(1, count - 1));
  return { ...frontPoint(region, position, width + step * (count - 1), Math.round((width * 304) / 205)), width, step };
}

interface SawaThrowProps {
  show: SawaShow;
  viewerSeat: Seat;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => TablePosition;
}

/** Sawa: the caller throws the whole hand down in front of them, and the others turn theirs up to be checked. */
export const SawaThrow: React.FC<SawaThrowProps> = ({ show, viewerSeat, region, getRelativePosition }) => {
  const callerCards = show.hands[show.caller] ?? [];
  const lastHit = (callerCards.length - 1) * CARD_GAP_MS + THROW_MS * THROW_HIT;
  const home = seatPoint(region, getRelativePosition(show.caller));

  const layOut = (seat: Seat) => {
    const isCaller = seat === show.caller;
    const position = getRelativePosition(seat);
    const cards = show.hands[seat] ?? [];
    // The viewer's own cards stay in the dock unless they are the ones thrown
    if (cards.length === 0 || (!isCaller && seat === viewerSeat)) return null;
    const lay = layFor(region, position, cards.length, isCaller);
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
          x={lay.x + along + (isCaller ? off.x / 2 : 0)}
          y={lay.y + o * o * 0.6 + (isCaller ? off.y / 2 : 0)}
          rot={o * 1.6 + (isCaller ? off.rot / 2 : 0)}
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

  const thrown = layFor(region, getRelativePosition(show.caller), callerCards.length, true);
  return (
    <div dir="ltr" data-testid="sawa-throw" className="pointer-events-none absolute left-0 top-0 z-[32]">
      <RugPuff x={thrown.x} y={thrown.y} width={thrown.width + thrown.step * (callerCards.length - 1) + 160} delayMs={lastHit} />
      {([0, 1, 2, 3] as Seat[]).map((seat) => (
        <React.Fragment key={seat}>{layOut(seat)}</React.Fragment>
      ))}
    </div>
  );
};
