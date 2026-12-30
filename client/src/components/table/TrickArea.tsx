import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Card,
  ClientMatchView,
  Seat,
  TrickPlay,
  partnerOf,
} from '@kammelhom/engine';
import {
  DEAL_FIRST_MS,
  DEAL_REST_MS,
  FIRST_DEAL_PACKETS_MS,
  FLIGHT_MS,
  FLOOR_SNAP_MS,
  REST_DEAL_PACKETS_MS,
  SUN,
  Vec,
  centerOf,
  DEALT_AWAY,
  dealAwayFrames,
  dealStartMs,
  fanCatches,
  firstDealDelayMs,
  getCardOrigin,
  isStill,
  measureThenMove,
  restDealDelayMs,
  hitMs,
  stageScaleOf,
  throwFrames,
  turn,
} from '../../animations/cardMotion';
import { GATHER_MS, PILE_HIT_MS, SWEEP_MS, Sweep, giveFrames, onPile, sweepFrames, turnOf, turned } from '../../animations/trickSweep';
import { isCalm } from '../../animations/useMotion';
import { soundEngine } from '../../audio/sounds';
import { CARD_SLOTS, PlayedCardSlot } from '../../layout/stageAdapter';
import { FloorCard } from './FloorCard';
import { Packet, THICK, cutEdges, lieOf } from './WonPiles';
import { CardBack, PlayingCard, lampOn } from '../cards/PlayingCard';
import { dir, t } from '../../i18n';

interface TrickAreaProps {
  match: ClientMatchView;
  playgroundScale: number;
  cardW: number;
  cardH: number;
  /** Seat centres relative to the table centre, in unscaled playground px. */
  seatOffsets: Record<'bottom' | 'right' | 'top' | 'left', Vec>;
  /** Where each player's won tricks lie, in the same px. */
  pileOffsets: Record<TablePosition, Vec>;
  /** How wide the cards on a pile are, in stage px. */
  pileCardW: number;
  /** Tricks already on each pile. */
  won: Record<Seat, number>;
  trickReveal: {
    plays: TrickPlay[];
    winnerSeat: Seat;
    trickIndex: number;
    sweeping: boolean;
    isLastTrick: boolean;
    tapDeadlineAt: number;
    tappedSeats: Seat[];
  } | null;
  /** The viewer's card, shown before the server answers. */
  sentCard: Card | null;
  onTakeTrick: () => void;
  getRelativePosition: (seat: Seat) => 'bottom' | 'right' | 'top' | 'left';
}

type TablePosition = 'bottom' | 'right' | 'top' | 'left';

/** Cards close up without hurry, so the eye can follow them. */
const GATHER_EASE = 'cubic-bezier(0.35, 0.1, 0.25, 1)';
/** The nearest way to lie along `other`, either end up. */
const along = (deg: number, other: number) => other + 180 * Math.round((deg - other) / 180);

/** 32 cards in layers of four, each this thick. */
const LAYER = 3;
/** Nobody stacks cards exactly: how far each layer sticks out to the side (px) and is turned (degrees). The top one lies straight. */
const LOOSE = [[0, 0], [1.6, 0.5], [-1.2, -0.7], [0.8, 0.3], [2, -0.4], [-0.8, 0.8], [1.2, -0.3], [-1.6, 0.6]];
const FIRST_PACK = 8;
const REST_PACK = 4;
/** The second time the cards lie smaller in the middle, as they fly. */
const REST_SIZE = DEALT_AWAY.from;

/** The pack in the middle of the rug, where dealt cards start (see dealFrom). Its lowest layer goes with the cards that made it up. */
const Pack: React.FC<{ layers: number; leavesMs: number[]; cardW: number; cardH: number }> = ({ layers, leavesMs, cardW, cardH }) => {
  const size = { width: cardW, height: cardH };
  return (
    <div data-testid="deal-pack" className="pack-put-down absolute flex items-center justify-center pointer-events-none">
      <div className={`thrown-shadow absolute ${leavesMs.length === layers ? 'pack-layer' : ''}`} style={{ ...size, animationDelay: `${leavesMs[layers - 1]}ms` }} />
      {Array.from({ length: layers }, (_, i) => {
        const goes = leavesMs[i];
        const deep = layers - 1 - i;
        const [slip, turned] = LOOSE[deep];
        return (
          <div key={i} className={`absolute ${goes === undefined ? '' : 'pack-layer'}`} style={{ ...size, animationDelay: `${goes}ms` }}>
            <CardBack
              className="absolute"
              // The cut sides show away from the sun: a light line and a dark one for the gap under it
              style={{
                ...size,
                transform: `translate(${deep * LAYER * SUN.x + slip}px, ${deep * LAYER * SUN.y}px) rotate(${turned}deg)`,
                boxShadow: `${1.4 * SUN.x}px ${1.4 * SUN.y}px 0 #efe3c8, ${LAYER * SUN.x}px ${LAYER * SUN.y}px 0 #8f7a55`,
              }}
            />
          </div>
        );
      })}
    </div>
  );
};

/** One card on its way to another player's fan. The bought card leaves the rug face up and turns face down on the way. */
const DealtAway: React.FC<{
  pos: TablePosition;
  to: Vec;
  /** How wide the pack is, as a part of a card on the rug. */
  pack: number;
  /** The first card of a packet: how many come together. */
  packet: number;
  spin: number;
  delayMs: number;
  cardW: number;
  cardH: number;
  bought?: Card;
}> = ({ pos, to, pack, packet, spin, delayMs, cardW, cardH, bought }) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const { card, shadow, ms } = dealAwayFrames(to, bought ? 1 : DEALT_AWAY.from, bought ? 0 : spin, isCalm(), pack);
    const timing: KeyframeAnimationOptions = { duration: ms, delay: delayMs, fill: 'both' };
    const flights = [cardRef.current?.animate(card, timing), shadowRef.current?.animate(shadow, timing)];
    const fan = packet && !isCalm() ? document.querySelector(`[data-fan="${pos}"]`) : null;
    if (fan) flights.push(fanCatches(fan, to, delayMs, packet));
    return () => flights.forEach((flight) => flight?.cancel());
  }, []);
  const size = { width: cardW, height: cardH };
  return (
    <>
      <div ref={shadowRef} className="thrown-shadow absolute opacity-0" style={size} />
      <div ref={cardRef} data-dealt-away className="absolute" style={size}>
        <CardBack className={bought ? 'held-turns-down' : ''} style={size} />
        {bought && (
          <div className="held-face absolute inset-0">
            <PlayingCard card={bought} style={size} />
          </div>
        )}
      </div>
    </>
  );
};

/**
 * Flies a card onto the table from where it really was: the viewer's hand or the player's seat. The viewer's own card
 * flies in the `data-air` layer, over the hand it leaves, and is laid in the trick when it lies still.
 */
const CardFlight: React.FC<{
  cardId: string;
  isOwn: boolean;
  /** Leaves with its back up and turns over in the air. */
  turnsUp: boolean;
  seatOffset: Vec;
  slot: PlayedCardSlot;
  playgroundScale: number;
  cardW: number;
  /** The trick is being taken already, so the card goes with it. */
  isSweeping: boolean;
  /** How its shadow lies: further away under the winner's card, gone in a packet. */
  shadow: React.CSSProperties;
  children: React.ReactNode;
}> = ({ cardId, isOwn, turnsUp, seatOffset, slot, playgroundScale, cardW, isSweeping, shadow, children }) => {
  const placeRef = useRef<HTMLDivElement | null>(null);
  const airRef = useRef<HTMLDivElement | null>(null);
  const [flips] = useState(turnsUp);
  const [air, setAir] = useState(() => (isOwn && !isStill() ? document.querySelector('[data-air]') : null));

  useLayoutEffect(() => {
    const el = placeRef.current;
    if (!el) return;
    const flights: Animation[] = [];
    const callOff = measureThenMove(() => {
      let dx = seatOffset.x - slot.cssX;
      let dy = seatOffset.y - slot.cssY;
      let startScale = isOwn ? 1.5 : 0.45;
      let spin = isOwn ? -slot.cssRotDeg : 40;
      const origin = getCardOrigin(cardId);
      if (origin) {
        const scale = stageScaleOf(el) * playgroundScale;
        const here = centerOf(el);
        dx = (origin.center.x - here.x) / scale;
        dy = (origin.center.y - here.y) / scale;
        startScale = origin.width / (cardW * scale);
        spin = turn(origin.angle - slot.cssRotDeg);
      }
      return () => {
        const { ms, ...frames } = throwFrames({ x: dx, y: dy }, startScale, spin, hitMs(isOwn), isOwn ? FLIGHT_MS.own : FLIGHT_MS.other, isCalm());
        for (const flying of [el, airRef.current]) {
          for (const part of ['card', 'shadow', 'shade'] as const) {
            const moved = flying?.querySelector(`[data-fly="${part}"]`)?.animate(frames[part], ms);
            if (moved) flights.push(moved);
          }
        }
        if (flights[0]) flights[0].onfinish = () => setAir(null);
      };
    });
    return () => {
      callOff();
      for (const flight of flights) flight.cancel();
    };
    // One flight per card: it runs when the card lands on the table and never again.
  }, []);

  const turned = { rotate: `${slot.cssRotDeg}deg` };
  const body = (
    <div className={flips ? 'card-thrown' : ''}>
      <div data-fly="shadow" className="absolute inset-0">
        <div className="h-full" style={shadow}>
          <div className="thrown-shadow h-full" style={turned} />
        </div>
      </div>
      <div data-fly="card">
        {children}
        <div data-fly="shade" className="absolute inset-0 z-10 opacity-0 mix-blend-multiply pointer-events-none">
          <div className="thrown-shade h-full" style={turned} />
        </div>
      </div>
    </div>
  );
  const flying = air && !isSweeping;
  return (
    <>
      <div ref={placeRef} style={{ visibility: flying ? 'hidden' : undefined }}>
        {body}
      </div>
      {flying &&
        createPortal(
          <div
            ref={airRef}
            aria-hidden
            className="absolute pointer-events-none"
            style={{ transform: `scale(${playgroundScale}) translate(${slot.cssX}px, ${slot.cssY}px)` }}
          >
            {body}
          </div>,
          air
        )}
    </>
  );
};

/** The four cards as one solid thing: the winner's card on top, their cut edges, and the back that lies up on the pile. */
const SolidTrick: React.FC<{ top: Card; sweep: Sweep; cardW: number; cardH: number }> = ({ top, sweep, cardW, cardH }) => {
  const { rot, axis } = turnOf(sweep);
  const thick = cardW * THICK;
  const size = { width: cardW, height: cardH };
  return (
    <>
      <div className="solid-side" style={{ ...size, borderRadius: cardW * 0.05, boxShadow: cutEdges(cardW, sweep.fromRot), transform: `translateZ(${thick / 2}px)` }}>
        <PlayingCard card={top} style={{ ...size, ...lampOn(sweep.fromRot) }} />
      </div>
      {[1, -1].map((side) => (
        <div
          key={side}
          className="solid-edge"
          data-axis={axis}
          style={
            axis === 'Y'
              ? { width: thick, height: cardH * 0.95, transform: `translateX(${(side * cardW) / 2}px) rotateY(90deg)` }
              : { width: cardW * 0.93, height: thick, transform: `translateY(${(side * cardH) / 2}px) rotateX(90deg)` }
          }
        />
      ))}
      <div className="solid-side" style={{ transform: `rotate${axis}(180deg) translateZ(${thick / 2}px) rotate(${sweep.rot - rot}deg)` }}>
        <Packet cardW={cardW} cardH={cardH} rot={sweep.rot} />
      </div>
    </>
  );
};

/** The trick on its way to the pile. Everything lies at its end already; the flight only plays over it. */
const TrickFlight: React.FC<{
  sweep: Sweep | null;
  /** The winner's card, and the player whose pile it goes to. */
  top: Card | undefined;
  pile: TablePosition | null;
  cardW: number;
  cardH: number;
  children: React.ReactNode;
}> = ({ sweep, top, pile, cardW, cardH, children }) => {
  const packetRef = useRef<HTMLDivElement | null>(null);
  const cardsRef = useRef<HTMLDivElement | null>(null);
  const blockRef = useRef<HTMLDivElement | null>(null);
  const turnRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const sweeping = sweep !== null;

  useLayoutEffect(() => {
    if (!sweep || isStill()) return;
    const calm = isCalm();
    const frames = sweepFrames(sweep, cardW * THICK, calm);
    const flights = [
      packetRef.current?.animate(frames.packet, SWEEP_MS),
      cardsRef.current?.animate(frames.cards, SWEEP_MS),
      blockRef.current?.animate(frames.block, SWEEP_MS),
      turnRef.current?.animate(frames.turn, SWEEP_MS),
      shadowRef.current?.animate(frames.shadow, SWEEP_MS),
      calm ? undefined : document.querySelector(`[data-pile="${pile}"]`)?.animate(giveFrames(sweep), { delay: PILE_HIT_MS, duration: SWEEP_MS - PILE_HIT_MS }),
    ];
    return () => flights.forEach((flight) => flight?.cancel());
    // One flight per trick
  }, [sweeping]);

  const end = sweep && turnOf(sweep);
  return (
    <>
      {sweep && <div ref={shadowRef} className="thrown-shadow absolute opacity-0" style={{ width: cardW, height: cardH }} />}
      <div
        ref={packetRef}
        className="relative flex items-center justify-center"
        style={{ transform: sweep && end ? onPile({ ...sweep, rot: end.rot }) : 'none' }}
      >
        <div ref={cardsRef} className="absolute flex items-center justify-center" style={{ opacity: sweep ? 0 : 1 }}>
          {children}
        </div>
        {sweep && end && top && (
          <div ref={blockRef} className="absolute">
            <div ref={turnRef} className="solid-trick" style={{ transform: turned(end.axis, end.dir * 180, cardW * THICK) }}>
              <SolidTrick top={top} sweep={sweep} cardW={cardW} cardH={cardH} />
            </div>
          </div>
        )}
      </div>
    </>
  );
};

/** Played cards sit at `CARD_SLOTS`; the bid card sits in the centre. */
export const TrickArea: React.FC<TrickAreaProps> = ({
  match,
  playgroundScale,
  cardW,
  cardH,
  seatOffsets,
  pileOffsets,
  pileCardW,
  won,
  trickReveal,
  sentCard,
  onTakeTrick,
  getRelativePosition,
}) => {
  const round = match.round;
  const dealt = isStill() ? `${match.roomId}-${round?.dealNumber}` : '';
  const lastDealKeyRef = useRef<string>(dealt);
  const lastCompletionKeyRef = useRef<string>(match.phase === 'playing' ? dealt : '');
  const [dealWave, setDealWave] = useState<'idle' | 'first' | 'rest'>('idle');
  const [floorRevealed, setFloorRevealed] = useState<boolean>(true);
  /** The trick the viewer just took: it leaves the table at once, not when the server answers. */
  const [taken, setTaken] = useState<number | null>(null);
  useEffect(() => {
    if (!trickReveal) setTaken(null);
  }, [trickReveal]);

  // First deal, floor card, then the dealer calls `أول`. Timers only, so a cancelled deal is silent.
  // Before the paint, so the floor card is not seen before it is dealt.
  useLayoutEffect(() => {
    if (!round || round.biddingPhase !== 'r1_fresh' || !round.floorCard) return;
    const dealKey = `${match.roomId}-${round.dealNumber}`;
    if (lastDealKeyRef.current === dealKey) return;
    lastDealKeyRef.current = dealKey;

    setFloorRevealed(false);
    const start = dealStartMs(round.dealNumber);
    const t1 = window.setTimeout(() => {
      setDealWave('first');
      soundEngine.playDeal(FIRST_DEAL_PACKETS_MS);
    }, start);

    const t2 = window.setTimeout(() => {
      setFloorRevealed(true);
      soundEngine.playFloorFlip();
      soundEngine.playVoice(round.dealerSeat, 'awal', 0.2);
    }, start + DEAL_FIRST_MS);

    // What is left of the pack is gone once the floor card lies on it
    const t3 = window.setTimeout(() => setDealWave((wave) => (wave === 'first' ? 'idle' : wave)), start + DEAL_FIRST_MS + FLOOR_SNAP_MS);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      lastDealKeyRef.current = ''; // a cancelled deal must replay (React StrictMode remounts)
    };
  // Do not depend on biddingPhase here: an accepted early bid must not cancel the deal reveal/awal
  // timers. The effect runs once when the deal appears; the timers finish even if bidding advances.
  }, [match.roomId, round?.dealNumber, Boolean(round?.floorCard), round?.dealerSeat]);

  // The last 3 cards each once the buy is settled. Before the paint, so the pack never blinks.
  useLayoutEffect(() => {
    if (!round) return;
    if (match.phase !== 'playing') return;
    const compKey = `${match.roomId}-${round.dealNumber}`;
    if (lastCompletionKeyRef.current === compKey) return;
    if (round.currentTrickIndex > 0 || round.completedTricks.length > 0) {
      lastCompletionKeyRef.current = compKey;
      return;
    }
    lastCompletionKeyRef.current = compKey;
    setDealWave('rest');
    soundEngine.playDeal(REST_DEAL_PACKETS_MS);
    const id = window.setTimeout(() => setDealWave('idle'), DEAL_REST_MS);
    return () => window.clearTimeout(id);
  }, [
    match.roomId,
    match.phase,
    round?.dealNumber,
    round?.dealerSeat,
  ]);

  if (!round) return null;

  const packKey = `${match.roomId}-${round.dealNumber}`;
  /** The cards of the three others, one after the other. The viewer's own fly to the hand by themselves. */
  const dealtAway = (cardsTo: (seat: Seat) => number, pack: number, delayFor: (cardIndex: number, seatOrder: number) => number) =>
    [0, 1, 2, 3].flatMap((order) => {
      const seat = ((round.dealerSeat + 1 + order) % 4) as Seat;
      const pos = getRelativePosition(seat);
      if (pos === 'bottom') return [];
      const cards = cardsTo(seat);
      return Array.from({ length: cards }, (_, n) => (
        <DealtAway key={`${packKey}-${pos}-${n}`} pos={pos} pack={pack} packet={n % 3 === 0 ? Math.min(3, cards - n) : 0} to={seatOffsets[pos]} spin={pos === 'left' ? -200 : 200} delayMs={delayFor(n, order)} cardW={cardW} cardH={cardH} />
      ));
    });

  // Deck cut stack at (0, 0)
  if (match.phase === 'cutting') {
    return (
      <div
        className="relative flex items-center justify-center"
        style={{ transform: `scale(${playgroundScale})` }}
      >
        <CardBack
          className="absolute"
          style={{ width: cardW, height: cardH, transform: 'translate(-22px, 0) rotate(-8deg)' }}
        />
        <CardBack
          className="absolute"
          style={{ width: cardW, height: cardH, transform: 'rotate(2deg)' }}
        />
        <CardBack
          className="absolute"
          style={{ width: cardW, height: cardH, transform: 'translate(22px, 0) rotate(11deg)' }}
        />
      </div>
    );
  }

  // FloorCard (Bid Card) stays centered at (0, 0) throughout bidding and 5-card doubling
  if (
    match.phase === 'bidding_r1' ||
    match.phase === 'kasho' ||
    match.phase === 'bidding_hokm_confirm' ||
    match.phase === 'bidding_r2' ||
    match.phase === 'doubling'
  ) {
    return (
      <div
        data-testid="playground-container"
        className="relative flex items-center justify-center"
        style={{ transform: `scale(${playgroundScale})` }}
      >
        <span data-deal-from className="absolute" style={{ width: cardW, height: cardH }} />
        {dealWave === 'first' && (
          <>
            <Pack layers={FIRST_PACK} leavesMs={[1, 2, 3, 5, 7].map((i) => FIRST_DEAL_PACKETS_MS[i])} cardW={cardW} cardH={cardH} />
            {dealtAway(() => 5, 1, firstDealDelayMs)}
          </>
        )}

        {round.floorCard && (floorRevealed || match.phase !== 'bidding_r1') && (
          <FloorCard key={`floor-${packKey}`} card={round.floorCard} width={cardW} height={cardH} />
        )}
      </div>
    );
  }

  // Playing / Trick Reveal (tap-to-take normal tricks & 5s / all-tap last trick)
  const displayedPlays = trickReveal
    ? trickReveal.plays
    : sentCard
      ? [...round.currentTrick, { seat: match.viewerSeat, card: sentCard }]
      : round.currentTrick;
  const iWonTrick = Boolean(
    trickReveal && trickReveal.winnerSeat === match.viewerSeat
  );
  const canTake = iWonTrick && !trickReveal?.isLastTrick;
  const isSweeping = Boolean(trickReveal?.sweeping) || (canTake && taken === trickReveal?.trickIndex);
  const canTapTable =
    (Boolean(trickReveal) && !isSweeping) || match.phase === 'sawa_pending';
  const iAlreadyTapped = Boolean(
    trickReveal?.tappedSeats.includes(match.viewerSeat)
  );
  // The packet lands exactly as the pile will show it, so the swap cannot be seen.
  let sweep: Sweep | null = null;
  let pile: TablePosition | null = null;
  const winnerRot = trickReveal ? CARD_SLOTS[getRelativePosition(trickReveal.winnerSeat)].cssRotDeg : 0;
  if (isSweeping && trickReveal) {
    const keeper = partnerOf(trickReveal.winnerSeat);
    pile = getRelativePosition(keeper);
    const { x, y } = pileOffsets[pile];
    const lie = lieOf(won[keeper]);
    sweep = {
      x: x + lie.x / playgroundScale,
      y: y + lie.y / playgroundScale,
      rot: lie.rot,
      scale: pileCardW / (cardW * playgroundScale),
      fromRot: winnerRot,
    };
  }

  return (
    <div
      data-testid="playground-container"
      className="relative flex items-center justify-center"
      style={{ transform: `scale(${playgroundScale})` }}
    >
      <span data-deal-from className="absolute" style={{ width: cardW * REST_SIZE, height: cardH * REST_SIZE }} />
      {/* The last three cards each */}
      {dealWave === 'rest' && displayedPlays.length === 0 && (
        <>
          <Pack layers={REST_PACK} leavesMs={REST_DEAL_PACKETS_MS} cardW={cardW * REST_SIZE} cardH={cardH * REST_SIZE} />
          {dealtAway((seat) => (seat === round.buyerSeat ? 2 : 3), REST_SIZE, restDealDelayMs)}
          {round.floorCard && round.buyerSeat !== null && round.buyerSeat !== match.viewerSeat && (
            <DealtAway pos={getRelativePosition(round.buyerSeat)} pack={1} packet={1} to={seatOffsets[getRelativePosition(round.buyerSeat)]} spin={0} delayMs={0} cardW={cardW} cardH={cardH} bought={round.floorCard} />
          )}
        </>
      )}

      {/* Full Center Tap-to-Take Hit Area during trick reveal & Free-mode Sawa */}
      {canTapTable && (
        <button
          type="button"
          data-testid="tap-to-take-area"
          onClick={() => {
            if (canTake && trickReveal) setTaken(trickReveal.trickIndex);
            onTakeTrick();
          }}
          aria-label={t('اضغط للمّ الأكلة')}
          className="absolute -inset-[300px] z-40 bg-transparent border-0 cursor-pointer flex items-end justify-center"
        >
          {trickReveal?.isLastTrick ? (
            <span
              dir={dir()}
              style={{ fontSize: `max(32px, 11px * var(--px) / ${playgroundScale})` }}
              className="say translate-y-[45px] pointer-events-none px-6 rounded-full leading-[1.56] font-bold whitespace-nowrap"
            >
              {iAlreadyTapped ? t('تم ✓ بانتظار البقية...') : t('اضغط للمّ الأكلة الأخيرة')}
            </span>
          ) : iWonTrick && trickReveal ? (
            <span
              dir={dir()}
              style={{ fontSize: `max(32px, 11px * var(--px) / ${playgroundScale})` }}
              className="say translate-y-[45px] pointer-events-none px-6 rounded-full leading-[1.56] font-bold whitespace-nowrap"
            >
              {t('اضغط للمّ الأكلة')}
            </span>
          ) : null}
        </button>
      )}

      {/* The trick: closes up under the winner's card, turns over on its way and lands on the pile of the winner's partner */}
      <TrickFlight sweep={sweep} top={trickReveal?.plays.find((p) => p.seat === trickReveal.winnerSeat)?.card} pile={pile} cardW={cardW} cardH={cardH}>
        {displayedPlays.map((play, idx) => {
          const pos = getRelativePosition(play.seat);
          const slot = CARD_SLOTS[pos];
          const isWinnerCard = Boolean(trickReveal && trickReveal.winnerSeat === play.seat);
          const isOpponentPlay = pos !== 'bottom';
          // A card played from the rug is face up already
          const turnsUp = isOpponentPlay && !document.querySelector(`[data-thrown-card="${play.card.id}"]`);
          // Gathered with the winner's card on top
          const under = isWinnerCard ? 0 : displayedPlays.length - idx;
          const risen = isWinnerCard && !sweep;
          const rise = sweep
            ? `transform ${GATHER_MS}ms ${GATHER_EASE}, opacity ${GATHER_MS}ms`
            : ['transform', 'opacity'].map((p) => `${p} var(--t-move) var(--ease-out) ${FLIGHT_MS.other}ms`).join(', ');

          return (
            <div
              key={play.card.id}
              data-testid={`played-card-${pos}`}
              className="absolute"
              style={{
                zIndex: 10 + idx + (isWinnerCard ? 20 : 0),
                // The last card still lands on top; then the winner's comes over it
                transition: sweep ? `transform ${GATHER_MS}ms ${GATHER_EASE}` : risen ? `z-index 0s ${FLIGHT_MS.other}ms` : 'none',
                transform: sweep
                  ? `translate(${under * SUN.x * 3}px, ${under * SUN.y * 3}px)`
                  : `translate(${slot.cssX}px, ${slot.cssY}px)`,
              }}
            >
              <CardFlight
                cardId={play.card.id}
                isOwn={!isOpponentPlay}
                turnsUp={turnsUp}
                seatOffset={seatOffsets[pos]}
                slot={slot}
                playgroundScale={playgroundScale}
                cardW={cardW}
                isSweeping={isSweeping}
                shadow={{ transition: rise, opacity: sweep ? 0 : risen ? 0.8 : 1, transform: risen ? 'translate(15px, 12px) scale(1.06)' : 'none' }}
              >
                {/* The winner rises off the others once the last card has landed */}
                <div
                  style={{
                    transition: rise,
                    transform: sweep ? `rotate(${along(slot.cssRotDeg, winnerRot)}deg) scale(1)` : `rotate(${slot.cssRotDeg}deg) scale(${risen ? 1.08 : 1})`,
                  }}
                >
                  <PlayingCard
                    card={play.card}
                    flipOnEnter={turnsUp}
                    style={{ width: cardW, height: cardH, ...lampOn(slot.cssRotDeg) }}
                  />
                </div>
              </CardFlight>
            </div>
          );
        })}
      </TrickFlight>
    </div>
  );
};
