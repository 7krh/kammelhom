import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { SAWA_LOOK_MS, Vec } from '../../animations/cardMotion';
import { StageRegion, fanPoint } from '../../layout/stageAdapter';
import { PICK_UP_MS, THROW_HIT, THROW_MS, TablePosition, ThrownCard, seatPoint } from './ThrownCard';

const CARD_GAP_MS = 55;

/** Cards thrown open on the rug: a Sawa, or the hand of whoever called كاشو. */
export interface SawaShow {
  key: string;
  caller: Seat;
  hands: Partial<Record<Seat, Card[]>>;
  /** The cards go to the caller's partner, and the scores come right after. After كاشو they go to the dealer. */
  gathering: boolean;
  to: Seat;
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
      ? { key, caller: round.pendingSawa.seat, hands: round.revealedHands, gathering: false, to: partnerOf(round.pendingSawa.seat) }
      : match.phase === 'kasho' && round && round.kashoSeat !== null
        ? { key, caller: round.kashoSeat, hands: round.revealedHands, gathering: false, to: round.dealerSeat }
        : null;
  const lastPending = useRef<SawaShow | null>(null);
  if (pending) lastPending.current = pending;

  useLayoutEffect(() => {
    const was = before.current;
    before.current = match;
    if (!isOver(match)) {
      if (was.phase === 'kasho' && match.phase !== 'kasho' && lastPending.current) setEnding({ ...lastPending.current, gathering: true });
      else if (isOver(was)) setEnding(null);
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
    setEnding({ key, caller, hands: { [caller]: cards }, gathering: false, to: partnerOf(caller) });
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
  const home = seatPoint(region, getRelativePosition(show.to));

  const layOut = (seat: Seat) => {
    const isCaller = seat === show.caller;
    const position = getRelativePosition(seat);
    const cards = show.hands[seat] ?? [];
    // The viewer's own cards stay in the dock unless they are the ones thrown
    if (cards.length === 0 || (!isCaller && seat === viewerSeat)) return null;
    const seatAt = seatPoint(region, position);
    const mid = (cards.length - 1) / 2;
    const own = seat === viewerSeat;
    const handStep = Math.min(region.handCardW * 0.63, (region.handWidth - 20 - region.handCardW) / Math.max(1, mid * 2));
    return cards.map((card, i) => {
      const o = i - mid;
      const { x, y, rot } = fanPoint(region, position, i, cards.length);
      const from: Vec = own ? { x: seatAt.x + o * handStep, y: seatAt.y - 40 } : seatAt;
      return (
        <ThrownCard
          key={card.id}
          card={card}
          x={x}
          y={y}
          rot={rot}
          width={region.fanW}
          from={from}
          fromScale={own ? region.handCardW / region.fanW : 0.5}
          delayMs={isCaller ? i * CARD_GAP_MS : lastHit + 160 + i * 25}
          zIndex={(isCaller ? 40 : 0) + i}
          turnsUp={!own}
          pickUpTo={show.gathering ? home : null}
        />
      );
    });
  };

  return (
    <div dir="ltr" data-testid="sawa-throw" className="pointer-events-none absolute left-0 top-0 z-[22]">
      {([0, 1, 2, 3] as Seat[]).map((seat) => (
        <React.Fragment key={seat}>{layOut(seat)}</React.Fragment>
      ))}
    </div>
  );
};
