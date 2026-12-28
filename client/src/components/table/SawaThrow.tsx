import React, { useEffect, useRef, useState } from 'react';
import { Card, ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { SAWA_LOOK_MS } from '../../animations/cardMotion';
import { handFan } from '../../layout/handFan';
import { StageRegion, fanPoint, handTop, openFan, pilePoint } from '../../layout/stageAdapter';
import { GATHER_MS, Lie, OpenCard, TAKE_MS } from './OpenCard';
import { TablePosition } from './throws';

/** The hand hits the rug, then opens; its last card stops on the snap of the sound (0.46 s into it). */
const CALLER = { hitMs: 250, openMs: 210, lift: 0.34 };
/** The others lay theirs open after it, one player after the other. */
const OTHERS = { hitMs: 230, openMs: 150, lift: 0.14 };
const OTHERS_FROM_MS = 600;
const NEXT_PLAYER_MS = 80;

export interface SawaShow {
  key: string;
  caller: Seat;
  hands: Partial<Record<Seat, Card[]>>;
  /** What nobody was shown: it stays in the hand until everything is gathered. */
  held: Partial<Record<Seat, Card[]>>;
  /** The cards go to the caller's partner; the scores come right after. */
  gathering: boolean;
}

const isOver = (match: ClientMatchView) => match.phase === 'round_over' || match.phase === 'match_over';

/** What a Sawa puts on the rug, kept there until its cards are gathered even when the round is already over. */
export function useSawaShow(match: ClientMatchView): SawaShow | null {
  const [ending, setEnding] = useState<SawaShow | null>(null);
  const [was, setWas] = useState(match);
  const { round } = match;
  const key = `${match.roomId}-${round?.dealNumber}`;

  const pending: SawaShow | null =
    match.phase === 'sawa_pending' && round?.pendingSawa
      ? { key, caller: round.pendingSawa.seat, hands: round.revealedHands, held: {}, gathering: false }
      : null;
  const lastPending = useRef<SawaShow | null>(null);
  if (pending) lastPending.current = pending;

  /** What the end of the round leaves on the rug; `ending` as it is if this is not the end. */
  const endOf = (): SawaShow | null => {
    if (!isOver(match)) return null;
    if (isOver(was) || !round || was.round?.dealNumber !== round.dealNumber) return ending;
    if (was.phase === 'sawa_pending' && lastPending.current) return { ...lastPending.current, gathering: true };
    // Limited mode: the tricks that appeared together are the hand that was thrown
    const swept = round.completedTricks.slice(was.round.completedTricks.length);
    if (was.phase !== 'playing' || swept.length === 0) return ending;
    const caller = swept[0].winnerSeat;
    const left = (seat: Seat) =>
      seat === match.viewerSeat && was.round!.myHand.length > 0 ? was.round!.myHand : swept.map((trick) => trick.plays.find((p) => p.seat === seat)!.card).reverse();
    const held = Object.fromEntries(([0, 1, 2, 3] as Seat[]).filter((seat) => seat !== caller).map((seat) => [seat, left(seat)]));
    return { key, caller, hands: { [caller]: left(caller) }, held, gathering: false };
  };
  // In the same render, so the piles never count these cards before they are there
  let shown = ending;
  if (was !== match) {
    shown = endOf();
    setWas(match);
    setEnding(shown);
  }

  useEffect(() => {
    if (!ending) return;
    const id = window.setTimeout(
      () => setEnding(ending.gathering ? null : { ...ending, gathering: true }),
      ending.gathering ? GATHER_MS + TAKE_MS : SAWA_LOOK_MS
    );
    return () => window.clearTimeout(id);
  }, [ending]);

  return pending ?? shown;
}

interface SawaThrowProps {
  show: SawaShow;
  viewerSeat: Seat;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => TablePosition;
}

/** How the cards are held before they are thrown: in the viewer's hand, or in the fan of backs behind a nameplate. */
function heldAt(region: StageRegion, position: TablePosition, cards: Card[]): Lie[] {
  if (position === 'bottom') {
    const { handCardW: width, handCardH, handWidth } = region;
    const middle = handTop(region) + handCardH / 2;
    return handFan(cards.map((c) => c.suit), width, handCardH, handWidth).map(({ x, y, rot }) => ({ x: region.playgroundCenterX + x, y: middle + y, rot, width }));
  }
  const k = region.seatScale;
  const x = position === 'top' ? region.playgroundCenterX : position === 'left' ? region.leftSeatLeft : region.rightSeatLeft;
  const top = position === 'top' ? region.topSeatTop : region.sideSeatY - 169 * k;
  return cards.map((_, n) => {
    const rot = (position === 'left' ? -1 : 1) * (n - (cards.length - 1) / 2) * Math.min(7, 34 / Math.max(1, cards.length - 1));
    const a = (rot * Math.PI) / 180;
    return { x: x + 132 * k * Math.sin(a), y: top + (239 - 132 * Math.cos(a)) * k, rot, width: 138 * k };
  });
}

/**
 * Sawa: the caller throws the whole hand on the middle of the rug, where it slides open. The others lay theirs open in
 * front of them to be checked. At the end everything becomes one packet and goes to the caller's partner.
 */
export const SawaThrow: React.FC<SawaThrowProps> = ({ show, viewerSeat, region, getRelativePosition }) => {
  const pack: Lie = { x: region.playgroundCenterX, y: region.playgroundCenterY, rot: 6, width: region.fanW };
  const home: Lie = { ...pilePoint(region, getRelativePosition(partnerOf(show.caller))), rot: 14, width: region.pileW };

  const layOut = (seat: Seat) => {
    const isCaller = seat === show.caller;
    const position = getRelativePosition(seat);
    const own = seat === viewerSeat;
    const shown = isCaller || (!own && Boolean(show.hands[seat]));
    const cards = show.hands[seat] ?? show.held[seat] ?? [];
    // Not shown to anybody: the viewer's own cards stay in the dock, the others' behind their nameplate
    if (!shown && !show.gathering && !(own && show.held[seat])) return null;
    const from = heldAt(region, position, cards);
    const places = !shown
      ? from
      : isCaller
        ? openFan(region, position, cards.length)
        : cards.map((_, i) => ({ ...fanPoint(region, position, i, cards.length), width: region.fanW }));
    const order = (seat - show.caller + 4) % 4;
    return cards.map((card, i) => (
      <OpenCard
        key={card.id}
        card={card}
        n={i}
        from={from[i]}
        places={places}
        thrown={shown ? { ...(isCaller ? CALLER : OTHERS), delayMs: isCaller ? 0 : OTHERS_FROM_MS + (order - 1) * NEXT_PLAYER_MS } : null}
        zIndex={(isCaller ? 40 : 0) + i}
        turnsUp={shown && !own}
        faceDown={!shown && !own}
        gather={show.gathering ? { pack, home } : null}
      />
    ));
  };

  return (
    <div dir="ltr" data-testid="sawa-throw" className="pointer-events-none absolute left-0 top-0 z-[22]">
      {([0, 1, 2, 3] as Seat[]).map((seat) => (
        <React.Fragment key={seat}>{layOut(seat)}</React.Fragment>
      ))}
    </div>
  );
};
