import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, ClientMatchView, Seat, partnerOf } from '@kammelhom/engine';
import { SAWA_LOOK_MS, handCardPose } from '../../animations/cardMotion';
import { StageRegion, fanPoint, heldPoint, pilePoint } from '../../layout/stageAdapter';
import { PlayingCard, lampOn } from '../cards/PlayingCard';
import { PICK_UP_MS, PilePlace, THROW_HIT, THROW_MS, TablePosition, ThrownCard, flyToPile, seatPoint } from './ThrownCard';
import { lieOf } from './WonPiles';

/** At most this long between two cards. */
const CARD_GAP_MS = 55;
const THROW_HIT_MS = THROW_MS * THROW_HIT;
/** The snap in the sound: the last card of the caller hits the rug here. */
const SNAP_MS = 440;
/** Then the others open theirs, one player after the other. */
const ANSWER_MS = 530;
const SEAT_GAP_MS = 60;
/** When the cards are gathered, each hand is picked up this long after the one before it. */
const HAND_LEAVES_MS = 25;
const CARD_RATIO = 304 / 205;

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
  const [was, setWas] = useState(match);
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

  /** What the end of the round, or a كاشو, leaves on the rug; `ending` as it is if nothing ended. */
  const endOf = (): SawaShow | null => {
    if (!isOver(match)) {
      if (was.phase === 'kasho' && match.phase !== 'kasho' && lastPending.current) return { ...lastPending.current, gathering: true };
      return isOver(was) ? null : ending;
    }
    if (isOver(was) || !round || was.round?.dealNumber !== round.dealNumber) return ending;
    if (was.phase === 'sawa_pending' && lastPending.current) return { ...lastPending.current, gathering: true };
    // Limited mode: the tricks that appeared together are the hand that was thrown
    const swept = round.completedTricks.slice(was.round.completedTricks.length);
    if (was.phase !== 'playing' || swept.length === 0) return ending;
    const caller = swept[0].winnerSeat;
    const cards = swept.map((trick) => trick.plays.find((p) => p.seat === caller)!.card).reverse();
    return { key, caller, hands: { [caller]: cards }, gathering: false, to: partnerOf(caller) };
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
      ending.gathering ? PICK_UP_MS : SAWA_LOOK_MS
    );
    return () => window.clearTimeout(id);
  }, [ending]);

  return pending ?? shown;
}

interface SawaThrowProps {
  show: SawaShow;
  /** Tricks already lying on the pile the cards go to. */
  onPile: number;
  viewerSeat: Seat;
  region: StageRegion;
  getRelativePosition: (seat: Seat) => TablePosition;
}

/** A card of the viewer's own hand that goes to the pile straight from there. */
const FromHand: React.FC<{ card: Card; pile: PilePlace; zIndex: number }> = ({ card, pile, zIndex }) => {
  // The hand is still on the screen while this is first drawn
  const [at] = useState(() => handCardPose(card.id));
  const [turned, setTurned] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!at) return;
    // Seen face up once, so it turns over instead of starting face down
    cardRef.current?.getBoundingClientRect();
    setTurned(true);
    return flyToPile(cardRef.current, shadowRef.current, at, pile);
  }, []);
  if (!at) return null;
  const height = at.width * CARD_RATIO;
  const box = { left: -at.width / 2, top: -height / 2, width: at.width, height, rotate: `${at.rot}deg` };
  return (
    <div className="absolute left-0 top-0" style={{ transform: `translate(${at.x}px, ${at.y}px)`, zIndex }}>
      <div ref={shadowRef} className="absolute left-0 top-0">
        <div className={`thrown-shadow absolute ${turned ? 'shadow-turns' : ''}`} style={box} />
      </div>
      <div ref={cardRef} className="absolute left-0 top-0">
        <div className="absolute" style={box}>
          <PlayingCard card={card} faceDown={turned} style={{ width: at.width, height, ...lampOn(at.rot) }} />
        </div>
      </div>
    </div>
  );
};

/** Sawa: the caller throws the whole hand down in front of them, and the others turn theirs up to be checked. */
export const SawaThrow: React.FC<SawaThrowProps> = ({ show, onPile, viewerSeat, region, getRelativePosition }) => {
  const callerCards = show.hands[show.caller] ?? [];
  // The hand of the viewer is still on the screen while this is first drawn
  const [ownHand] = useState(() => (show.caller === viewerSeat ? callerCards.map((card) => handCardPose(card.id)) : []));
  const gap = Math.min(CARD_GAP_MS, (SNAP_MS - THROW_HIT_MS) / Math.max(1, callerCards.length - 1));
  const firstLeaves = SNAP_MS - THROW_HIT_MS - (callerCards.length - 1) * gap;
  const home = getRelativePosition(show.to);

  /** The nth card of every hand makes up the nth trick, lying as the pile will show it. */
  const placeOnPile = (n: number, after: number): PilePlace => {
    const at = pilePoint(region, home);
    const lie = lieOf(onPile + n);
    return { x: at.x + lie.x, y: at.y + lie.y, rot: lie.rot, width: region.pileW, start: after * HAND_LEAVES_MS, shadow: n === 0 };
  };

  const layOut = (seat: Seat) => {
    const after = (seat - show.caller + 4) % 4;
    const position = getRelativePosition(seat);
    const cards = show.hands[seat] ?? [];
    // The viewer's own cards stay in the dock unless they are the ones thrown
    if (after > 0 && seat === viewerSeat) {
      return show.gathering && cards.map((card, i) => <FromHand key={card.id} card={card} pile={placeOnPile(i, after)} zIndex={i * 4 + after} />);
    }
    const own = seat === viewerSeat;
    return cards.map((card, i) => {
      const { x, y, rot } = fanPoint(region, position, i, cards.length);
      const from = own ? ownHand[i] : heldPoint(region, position as Exclude<TablePosition, 'bottom'>, i, cards.length);
      return (
        <ThrownCard
          key={card.id}
          card={card}
          x={x}
          y={y}
          rot={rot}
          width={region.fanW}
          from={from ?? seatPoint(region, position)}
          fromScale={from ? from.width / region.fanW : undefined}
          fromRot={from?.rot}
          swing={own ? 0 : 80 * region.seatScale * (position === 'left' ? 1 : position === 'right' ? -1 : i < cards.length / 2 ? 1 : -1)}
          delayMs={after === 0 ? firstLeaves + i * gap : ANSWER_MS + (after - 1) * SEAT_GAP_MS + i * 25}
          zIndex={show.gathering ? i * 4 + after : (after === 0 ? 40 : 0) + i}
          turnsUp={!own}
          pile={show.gathering ? placeOnPile(i, after) : null}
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
