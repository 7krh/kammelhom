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
  FLOOR_LEAD_MS,
  REST_DEAL_PACKETS_MS,
  Vec,
  centerOf,
  dealFrames,
  dealStartMs,
  getCardOrigin,
  isStill,
  measureThenMove,
  SETTLE_MS,
  hitMs,
  stageScaleOf,
  throwFrames,
} from '../../animations/cardMotion';
import { GATHER_MS, SWEEP_MS, onPile, quarterTurn, sweepFrames } from '../../animations/trickSweep';
import { isCalm } from '../../animations/useMotion';
import { soundEngine } from '../../audio/sounds';
import { CARD_SLOTS, PlayedCardSlot } from '../../layout/stageAdapter';
import { FloorCard } from './FloorCard';
import { scatter } from './throws';
import { Packet, lieOf } from './WonPiles';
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

/** Where a played card lies. No two throws lie exactly alike. */
function slotOf(pos: TablePosition, card: Card): PlayedCardSlot {
  const { cssX, cssY, cssRotDeg } = CARD_SLOTS[pos];
  const lie = scatter(card.id);
  return { cssX: cssX + lie.x, cssY: cssY + lie.y * 0.6, cssRotDeg: cssRotDeg + lie.rot };
}

/** The shorter way round. */
const turn = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** The pack is smaller than a card on the rug, so it never takes the eye from the floor card. */
const PACK_SIZE = 0.78;
/** 32 cards in layers of four, each this thick. */
const PACK_LAYERS = 8;
const LAYER = 4.5;
/** The layers still there while the players bid. */
const LEFT_OVER = 3;

/** From the middle of the table, just past the edge of the floor card. */
const PACK_ASIDE = 200;

interface PackSpot extends Vec {
  angle: number;
}

/** At the dealer's right hand, nearer to them than to anyone else and clear of the floor card. */
function packSpot(dealer: TablePosition, seats: Record<TablePosition, Vec>): PackSpot {
  const x = seats.right.x * 0.53;
  return {
    top: { x: -PACK_ASIDE, y: seats.top.y * 0.57, angle: 5 },
    bottom: { x: PACK_ASIDE, y: seats.bottom.y * 0.39, angle: 5 },
    left: { x: -x, y: 0, angle: -6 },
    right: { x, y: 0, angle: 6 },
  }[dealer];
}

/** The dealer's pack, put down from the seat. The top layer goes with the cards that made it up. */
const Pack: React.FC<{ at: PackSpot; layers: number; leavesMs: number[]; from: Vec | null; cardW: number; cardH: number }> = ({ at, layers, leavesMs, from, cardW, cardH }) => {
  const a = (at.angle * Math.PI) / 180;
  // The paper's edge shows below, also when the pack is turned
  const edge = [1, 2, 3].map((n) => {
    const down = (n * LAYER) / 3;
    return `${down * Math.sin(a)}px ${down * Math.cos(a)}px 0 ${n === 2 ? '#a8946c' : '#efe3c8'}`;
  });
  const size = { width: cardW * PACK_SIZE, height: cardH * PACK_SIZE };
  return (
    <div
      data-testid="deal-pack"
      className={`absolute flex items-center justify-center pointer-events-none ${from ? 'pack-put-down' : ''}`}
      style={{ transform: `translate(${at.x}px, ${at.y}px)`, '--fx': `${from?.x ?? 0}px`, '--fy': `${from?.y ?? 0}px` } as React.CSSProperties}
    >
      <div
        className={`thrown-shadow absolute ${leavesMs.length === layers ? 'pack-layer' : ''}`}
        style={{ ...size, transform: `translate(0px, ${LAYER}px) rotate(${at.angle}deg)`, animationDelay: `${leavesMs[layers - 1]}ms` }}
      />
      {Array.from({ length: layers }, (_, i) => {
        const goes = leavesMs[layers - 1 - i];
        return (
          <CardBack
            key={i}
            className={`absolute ${goes === undefined ? '' : 'pack-layer'}`}
            style={{ ...size, boxShadow: edge.join(', '), transform: `translate(0px, ${-i * LAYER}px) rotate(${at.angle}deg)`, animationDelay: `${goes}ms` }}
          />
        );
      })}
    </div>
  );
};

/** The shadow under one packet on its way; the cards themselves belong to the hands they fly to. */
const PacketShadow: React.FC<{ from: PackSpot; to: Vec; delayMs: number; cardW: number; cardH: number }> = ({ from, to, delayMs, cardW, cardH }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const { shadow, ms } = dealFrames({ x: from.x - to.x, y: from.y - to.y }, 1, from.angle, 0, isCalm());
    const flight = ref.current?.animate(shadow, { duration: ms, delay: delayMs, fill: 'backwards' });
    return () => flight?.cancel();
  }, []);
  return (
    <div className="absolute" style={{ transform: `translate(${to.x}px, ${to.y}px)` }}>
      <div ref={ref} className="thrown-shadow opacity-0" style={{ width: cardW * PACK_SIZE, height: cardH * PACK_SIZE }} />
    </div>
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
      let startScale = isOwn ? 1.5 : 0.55;
      let spin = isOwn ? -slot.cssRotDeg : 70;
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
        const { ms, ...frames } = throwFrames({ x: dx, y: dy }, startScale, spin, isOwn, isCalm());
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
        <div data-fly="shade" className="absolute inset-0 z-10 opacity-0 pointer-events-none">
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

/** The trick on its way to the pile. Everything lies at its end already; the flight only plays over it. */
const TrickFlight: React.FC<{ sweep: Parameters<typeof sweepFrames>[0] | null; cardW: number; cardH: number; children: React.ReactNode }> = ({
  sweep,
  cardW,
  cardH,
  children,
}) => {
  const packetRef = useRef<HTMLDivElement | null>(null);
  const facesRef = useRef<HTMLDivElement | null>(null);
  const backRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const sweeping = sweep !== null;

  useLayoutEffect(() => {
    if (!sweep || isStill()) return;
    const frames = sweepFrames(sweep, isCalm());
    const flights = [
      packetRef.current?.animate(frames.packet, SWEEP_MS),
      facesRef.current?.animate(frames.faces, SWEEP_MS),
      backRef.current?.animate(frames.back, SWEEP_MS),
      shadowRef.current?.animate(frames.shadow, SWEEP_MS),
    ];
    return () => flights.forEach((flight) => flight?.cancel());
    // One flight per trick
  }, [sweeping]);

  const lying = sweep && { transform: `translate(${sweep.from.x}px, ${sweep.from.y}px) rotate(${sweep.fromRot}deg)` };
  return (
    <>
      {lying && (
        <div ref={shadowRef} className="absolute flex items-center justify-center opacity-0">
          <div className="absolute" style={lying}>
            <div className="thrown-shadow" style={{ width: cardW, height: cardH }} />
          </div>
        </div>
      )}
      <div ref={packetRef} className="relative flex items-center justify-center" style={{ transform: sweep ? onPile(sweep) : 'none' }}>
        <div ref={facesRef} className="absolute flex items-center justify-center" style={{ transform: sweep ? 'scaleX(0)' : 'none' }}>
          {children}
        </div>
        {sweep && lying && (
          <div ref={backRef} className="absolute flex items-center justify-center">
            <div className="absolute" style={lying}>
              <Packet cardW={cardW} cardH={cardH} rot={sweep.fromRot + sweep.rot} />
            </div>
          </div>
        )}
      </div>
    </>
  );
};

/** Pressed on a card that was called إكة, once it lies still, and stays there as long as the trick does. */
const EkkaSeal: React.FC<{ pos: TablePosition; leaving: boolean; playgroundScale: number; cardH: number }> = ({
  pos,
  leaving,
  playgroundScale,
  cardH,
}) => {
  const [lies] = useState(isStill);
  // Bigger where the cards are small, so the word stays readable
  const k = Math.max(1, 0.685 / playgroundScale);
  // The corner that the cards of the others leave free. At the top it lies lower, clear of the tags under the name.
  const at = pos === 'top' ? { left: 150 + 95 * (k - 1), top: 70 + 54 * k } : { left: 8 + 54 * k, top: cardH - 8 - 54 * k };
  return (
    <div
      data-testid="ekka-seal"
      data-lies={lies || undefined}
      dir={dir()}
      className="ekka-seal"
      style={
        {
          ...at,
          scale: k,
          rotate: `${-CARD_SLOTS[pos].cssRotDeg - 6}deg`,
          opacity: leaving ? 0 : 1,
          '--wait': `${hitMs(pos === 'bottom') + SETTLE_MS}ms`,
        } as React.CSSProperties
      }
    >
      <i />
      <b>{t('إكة')}</b>
    </div>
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
  const firstPackRef = useRef<{ key: string; pack: { layers: number; leavesMs: number[] } }>({ key: '', pack: { layers: 0, leavesMs: [] } });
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
    setDealWave('first');
    const start = dealStartMs(round.dealNumber);
    const t1 = window.setTimeout(() => soundEngine.playDeal(FIRST_DEAL_PACKETS_MS), start);

    const t2 = window.setTimeout(() => setFloorRevealed(true), start + DEAL_FIRST_MS - FLOOR_LEAD_MS);

    const t3 = window.setTimeout(() => {
      setDealWave('idle');
      soundEngine.playFloorFlip();
      soundEngine.playVoice(round.dealerSeat, 'awal', 0.2);
    }, start + DEAL_FIRST_MS);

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

  const dealer = getRelativePosition(round.dealerSeat);
  const dealerAt = seatOffsets[dealer];
  const pack = packSpot(dealer, seatOffsets);
  const packKey = `${match.roomId}-${round.dealNumber}`;
  const dealStart = dealStartMs(round.dealNumber);
  // A table opened in the middle of the bidding shows only what is left of the pack
  if (firstPackRef.current.key !== packKey) {
    const fresh = round.biddingPhase === 'r1_fresh' && !isStill();
    firstPackRef.current = {
      key: packKey,
      pack: fresh ? { layers: PACK_LAYERS, leavesMs: [1, 2, 3, 5, 7].map((i) => dealStart + FIRST_DEAL_PACKETS_MS[i]) } : { layers: LEFT_OVER, leavesMs: [] },
    };
  }
  const firstPack = firstPackRef.current.pack;
  /** Where dealt cards start (see dealFrom). */
  const dealSpots = (
    <>
      <span data-deal-from="pack" data-angle={pack.angle} className="absolute" style={{ width: cardW * PACK_SIZE, height: cardH * PACK_SIZE, transform: `translate(${pack.x}px, ${pack.y}px)` }} />
      <span data-deal-from="floor" className="absolute" style={{ width: cardW, height: cardH }} />
    </>
  );
  const packetShadows = (packetsMs: number[]) =>
    packetsMs.map((delayMs, i) => {
      const seat = ((round.dealerSeat + 1 + i) % 4) as Seat;
      return <PacketShadow key={`${packKey}-${i}`} from={pack} to={seatOffsets[getRelativePosition(seat)]} delayMs={delayMs} cardW={cardW} cardH={cardH} />;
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
        {dealSpots}
        <Pack
          key={packKey}
          at={pack}
          {...firstPack}
          from={firstPack.leavesMs.length ? { x: dealerAt.x - pack.x, y: dealerAt.y - pack.y } : null}
          cardW={cardW}
          cardH={cardH}
        />
        {dealWave === 'first' && packetShadows(FIRST_DEAL_PACKETS_MS.map((ms) => dealStart + ms))}

        {round.floorCard && (floorRevealed || match.phase !== 'bidding_r1') && (
          <FloorCard key={`floor-${packKey}`} card={round.floorCard} from={pack} width={cardW} height={cardH} />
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
  // The others close up under the winner's card. The packet lands exactly as the pile will show it, so the swap cannot be seen.
  let sweep: Parameters<typeof sweepFrames>[0] | null = null;
  if (isSweeping && trickReveal) {
    const keeper = partnerOf(trickReveal.winnerSeat);
    const pile = pileOffsets[getRelativePosition(keeper)];
    const lie = lieOf(won[keeper], pileCardW);
    const { cssX, cssY, cssRotDeg } = slotOf(getRelativePosition(trickReveal.winnerSeat), trickReveal.plays.find((p) => p.seat === trickReveal.winnerSeat)!.card);
    const rot = quarterTurn(lie.rot - cssRotDeg);
    sweep = {
      from: { x: cssX * 0.5, y: cssY * 0.5 },
      fromRot: lie.rot - rot,
      to: { x: pile.x + lie.x / playgroundScale, y: pile.y + lie.y / playgroundScale },
      rot,
      scale: pileCardW / (cardW * playgroundScale),
    };
  }

  return (
    <div
      data-testid="playground-container"
      className="relative flex items-center justify-center"
      style={{ transform: `scale(${playgroundScale})` }}
    >
      {dealSpots}
      {/* The last three cards each */}
      {dealWave === 'rest' && displayedPlays.length === 0 && (
        <>
          <Pack at={pack} layers={LEFT_OVER} leavesMs={REST_DEAL_PACKETS_MS.slice(1)} from={null} cardW={cardW} cardH={cardH} />
          {packetShadows(REST_DEAL_PACKETS_MS)}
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
              className="say translate-y-[45px] pointer-events-none px-6 rounded-full text-[32px] leading-[50px] font-bold whitespace-nowrap"
            >
              {iAlreadyTapped ? t('تم ✓ بانتظار البقية...') : t('اضغط للمّ الأكلة الأخيرة')}
            </span>
          ) : iWonTrick && trickReveal ? (
            <span
              dir={dir()}
              className="say translate-y-[45px] pointer-events-none px-6 rounded-full text-[32px] leading-[50px] font-bold whitespace-nowrap"
            >
              {t('اضغط للمّ الأكلة')}
            </span>
          ) : null}
        </button>
      )}

      {/* The trick: closes up, turns face down in the air and lands on the pile of the winner's partner */}
      <TrickFlight sweep={sweep} cardW={cardW} cardH={cardH}>
        {displayedPlays.map((play, idx) => {
          const pos = getRelativePosition(play.seat);
          const slot = slotOf(pos, play.card);
          const isWinnerCard = Boolean(trickReveal && trickReveal.winnerSeat === play.seat);
          const isOpponentPlay = pos !== 'bottom';
          // A card played from the rug is face up already
          const turnsUp = isOpponentPlay && !document.querySelector(`[data-thrown-card="${play.card.id}"]`);
          // Gathered with the winner's card on top
          const under = isWinnerCard ? 0 : displayedPlays.length - idx;
          const risen = isWinnerCard && !sweep;
          const rise = sweep
            ? `transform ${GATHER_MS}ms var(--ease-out), opacity ${GATHER_MS}ms`
            : ['transform', 'opacity'].map((p) => `${p} var(--t-move) var(--ease-out) ${hitMs(false) + SETTLE_MS}ms`).join(', ');

          return (
            <div
              key={play.card.id}
              data-testid={`played-card-${pos}`}
              className="absolute"
              style={{
                zIndex: 10 + idx + (isWinnerCard ? 20 : 0),
                transition: sweep ? `transform ${GATHER_MS}ms var(--ease-out)` : 'none',
                transform: sweep
                  ? `translate(${sweep.from.x + under}px, ${sweep.from.y + under * 3}px)`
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
                shadow={{ transition: rise, opacity: sweep ? 0 : risen ? 0.8 : 1, transform: risen ? 'translate(10px, 16px) scale(1.06)' : 'none' }}
              >
                {/* The winner rises off the others once the last card has landed */}
                <div
                  style={{
                    transition: rise,
                    transform: sweep
                      ? `rotate(${slot.cssRotDeg + quarterTurn(sweep.fromRot - slot.cssRotDeg)}deg) scale(1)`
                      : `translate(${risen ? '-4px, -7px' : '0px, 0px'}) rotate(${slot.cssRotDeg}deg) scale(${risen ? 1.08 : 1})`,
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
        {/* Above all four cards, so the last ones never hide the word */}
        {displayedPlays.map((play) => {
          if (!play.declaredEkka) return null;
          const pos = getRelativePosition(play.seat);
          const { cssX, cssY, cssRotDeg } = slotOf(pos, play.card);
          const won = trickReveal?.winnerSeat === play.seat;
          return (
            <div
              key={play.card.id}
              className="pointer-events-none absolute"
              style={{
                zIndex: 40,
                width: cardW,
                height: cardH,
                transition: `transform var(--t-move) var(--ease-out) ${hitMs(false) + SETTLE_MS}ms`,
                transform: `translate(${cssX - (won ? 4 : 0)}px, ${cssY - (won ? 7 : 0)}px) rotate(${cssRotDeg}deg) scale(${won ? 1.08 : 1})`,
              }}
            >
              <EkkaSeal pos={pos} leaving={isSweeping} playgroundScale={playgroundScale} cardH={cardH} />
            </div>
          );
        })}
      </TrickFlight>
    </div>
  );
};
