import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  REST_DEAL_PACKETS_MS,
  Vec,
  centerOf,
  dealStartMs,
  firstDealDelayMs,
  getCardOrigin,
  restDealDelayMs,
  isStill,
  measureThenMove,
  SETTLE_MS,
  hitMs,
  stageScaleOf,
  throwFrames,
} from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { soundEngine } from '../../audio/sounds';
import { CARD_SLOTS, PlayedCardSlot } from '../../layout/stageAdapter';
import { lieOf } from './WonPiles';
import { CardBack, PlayingCard } from '../cards/PlayingCard';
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

/** How far from the middle of the rug towards the dealer the pack lies. */
const DECK_AT = 0.42;

type TablePosition = 'bottom' | 'right' | 'top' | 'left';

// The server holds the trick for 460 ms while sweeping: gather into one, then fly to the pile.
const GATHER_MS = 150;
const FLY_AFTER_MS = 100;
const SWEEP_FLY_MS = 250;

/** The shorter way round. */
const turn = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** The dealer's pack. It gets thinner with every second packet; after the last cards nothing is left. */
const Deck: React.FC<{ at: Vec; packetsMs: readonly number[]; empties: boolean; cardW: number; cardH: number }> = ({ at, packetsMs, empties, cardW, cardH }) => (
  <>
    {[0, 1, 2, 3].map((i) => {
      const goes = packetsMs[Math.round(((4 - i) * packetsMs.length) / 4) - 1];
      return (
        <CardBack
          key={i}
          className={`absolute pointer-events-none ${i > 0 || empties ? 'deck-layer' : ''}`}
          style={{ width: cardW * 0.78, height: cardH * 0.78, transform: `translate(${at.x - i * 2}px, ${at.y - i * 4}px)`, animationDelay: `${goes}ms` }}
        />
      );
    })}
  </>
);

/** Cards leaving the deck for the three opponents (the viewer's own cards fly into the hand). */
const DealBurst: React.FC<{
  cardsPerSeat: number[];
  delayFor: (cardIndex: number, seatOrder: number) => number;
  seats: { pos: TablePosition; order: number }[];
  seatOffsets: Record<TablePosition, Vec>;
  from: Vec;
  cardW: number;
  cardH: number;
}> = ({ cardsPerSeat, delayFor, seats, seatOffsets, from, cardW, cardH }) => (
  <>
    {seats.flatMap(({ pos, order }, i) =>
      Array.from({ length: cardsPerSeat[i] }, (_, n) => (
        <CardBack
          key={`${pos}-${n}`}
          className="deal-fly absolute pointer-events-none"
          style={
            {
              width: cardW * 0.78,
              height: cardH * 0.78,
              '--fx': `${from.x}px`,
              '--fy': `${from.y}px`,
              '--dx': `${seatOffsets[pos].x}px`,
              '--dy': `${seatOffsets[pos].y}px`,
              '--spin': `${{ left: -90, right: 90, top: 14, bottom: 0 }[pos] + (n % 3) * 7}deg`,
              animationDelay: `${delayFor(n, order)}ms`,
            } as React.CSSProperties
          }
        />
      ))
    )}
  </>
);

/** Flies a card onto the table from where it really was: the viewer's hand or the player's seat. */
const CardFlight: React.FC<{
  cardId: string;
  isOwn: boolean;
  seatOffset: Vec;
  slot: PlayedCardSlot;
  playgroundScale: number;
  cardW: number;
  isSweeping: boolean;
  children: React.ReactNode;
}> = ({ cardId, isOwn, seatOffset, slot, playgroundScale, cardW, isSweeping, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let flight: Animation | undefined;
    let shade: Animation | undefined;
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
        const { card, shadow, ms } = throwFrames({ x: dx, y: dy }, startScale, spin, isOwn, isCalm());
        flight = el.animate(card, ms);
        shade = shadowRef.current?.animate(shadow, ms);
      };
    });
    return () => {
      callOff();
      flight?.cancel();
      shade?.cancel();
    };
    // One flight per card: it runs when the card lands on the table and never again.
  }, []);

  return (
    <>
      <div ref={shadowRef} className={`absolute inset-0 transition-opacity duration-150 ${isSweeping ? 'opacity-0' : ''}`}>
        <div className="thrown-shadow h-full" style={{ rotate: `${slot.cssRotDeg}deg` }} />
      </div>
      <div ref={ref}>{children}</div>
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
  useEffect(() => {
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
      setDealWave('idle');
      setFloorRevealed(true);
      soundEngine.playFloorFlip();
      soundEngine.playVoice(round.dealerSeat, 'awal', 0.2);
    }, start + DEAL_FIRST_MS);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      lastDealKeyRef.current = ''; // a cancelled deal must replay (React StrictMode remounts)
    };
  // Do not depend on biddingPhase here: an accepted early bid must not cancel the deal reveal/awal
  // timers. The effect runs once when the deal appears; the timers finish even if bidding advances.
  }, [match.roomId, round?.dealNumber, Boolean(round?.floorCard), round?.dealerSeat]);

  // The last 3 cards each once the buy is settled.
  useEffect(() => {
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

  const opponents = ([0, 1, 2, 3] as Seat[])
    .filter((seat) => seat !== match.viewerSeat)
    .map((seat) => ({
      seat,
      pos: getRelativePosition(seat),
      order: (seat - round.dealerSeat + 3) % 4,
    }));

  // The dealer keeps the pack on the rug in front of them
  const dealerAt = seatOffsets[getRelativePosition(round.dealerSeat)];
  const deck = { x: dealerAt.x * DECK_AT, y: dealerAt.y * DECK_AT };
  /** Where the viewer's own dealt cards start (see HandCard). */
  const deckSpot = <span data-deal-deck className="absolute" style={{ transform: `translate(${deck.x}px, ${deck.y}px)` }} />;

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
        {deckSpot}
        {dealWave !== 'idle' && (
          <div className="relative flex items-center justify-center">
            <Deck at={deck} packetsMs={FIRST_DEAL_PACKETS_MS} empties={false} cardW={cardW} cardH={cardH} />
            <DealBurst
              from={deck}
              cardsPerSeat={[5, 5, 5]}
              delayFor={firstDealDelayMs}
              seats={opponents}
              seatOffsets={seatOffsets}
              cardW={cardW}
              cardH={cardH}
            />
          </div>
        )}

        {round.floorCard && (floorRevealed || match.phase !== 'bidding_r1') && (
          <div
            data-testid="floor-card"
            className="floor-from-deck absolute"
            style={{ '--fx': `${deck.x}px`, '--fy': `${deck.y}px` } as React.CSSProperties}
          >
            <PlayingCard
              card={round.floorCard}
              flipOnEnter
              style={{ width: cardW, height: cardH }}
            />
          </div>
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
  // The trick lands exactly as the pile will show its next card, so the swap cannot be seen.
  let sweepTo = 'translate(0px, 0px) rotate(0deg) scale(1)';
  if (isSweeping && trickReveal) {
    const keeper = partnerOf(trickReveal.winnerSeat);
    const { x, y } = pileOffsets[getRelativePosition(keeper)];
    const lie = lieOf(won[keeper]);
    sweepTo = `translate(${x + lie.x / playgroundScale}px, ${y + lie.y / playgroundScale}px) rotate(${lie.rot}deg) scale(${pileCardW / (cardW * playgroundScale)})`;
  }

  return (
    <div
      data-testid="playground-container"
      className="relative flex items-center justify-center"
      style={{ transform: `scale(${playgroundScale})` }}
    >
      {deckSpot}
      {/* +3 Completion Deal Burst */}
      {dealWave === 'rest' && displayedPlays.length === 0 && (
        <div className="relative flex items-center justify-center pointer-events-none">
          <Deck at={deck} packetsMs={REST_DEAL_PACKETS_MS} empties cardW={cardW} cardH={cardH} />
          <DealBurst
            from={deck}
            cardsPerSeat={opponents.map(({ seat }) => (seat === round.buyerSeat ? 2 : 3))}
            delayFor={restDealDelayMs}
            seats={opponents}
            seatOffsets={seatOffsets}
            cardW={cardW}
            cardH={cardH}
          />
        </div>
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

      {/* The trick: gathers, turns face down and flies to the pile of the winner's partner */}
      <div
        className="relative flex items-center justify-center"
        style={{
          transition: isSweeping
            ? `transform ${SWEEP_FLY_MS}ms cubic-bezier(0.45, 0, 0.25, 1) ${FLY_AFTER_MS}ms`
            : 'none',
          transform: sweepTo,
        }}
      >
        {displayedPlays.map((play, idx) => {
          const pos = getRelativePosition(play.seat);
          const slot = CARD_SLOTS[pos];
          const isWinnerCard = Boolean(trickReveal && trickReveal.winnerSeat === play.seat);
          const isOpponentPlay = pos !== 'bottom';
          // Gathered with the winner's card on top
          const under = isWinnerCard ? 0 : displayedPlays.length - idx;

          return (
            <div
              key={play.card.id}
              data-testid={`played-card-${pos}`}
              className="absolute"
              style={{
                zIndex: 10 + idx + (isWinnerCard ? 20 : 0),
                transition: isSweeping ? `transform ${GATHER_MS}ms ease-out` : 'none',
                transform: isSweeping
                  ? `translate(${under * 2}px, ${under * 2}px)`
                  : `translate(${slot.cssX}px, ${slot.cssY}px)`,
              }}
            >
              <CardFlight
                cardId={play.card.id}
                isOwn={!isOpponentPlay}
                seatOffset={seatOffsets[pos]}
                slot={slot}
                playgroundScale={playgroundScale}
                cardW={cardW}
                isSweeping={isSweeping}
              >
                <div
                  style={{
                    // The winner rises once the last card has landed
                    transition: isSweeping
                      ? `transform ${GATHER_MS}ms ease-out`
                      : `transform 240ms cubic-bezier(0.22, 1, 0.36, 1) ${hitMs(false) + SETTLE_MS}ms`,
                    transform: isSweeping
                      ? 'rotate(0deg) scale(1)'
                      : `rotate(${slot.cssRotDeg}deg) scale(${isWinnerCard ? 1.08 : 1})`,
                  }}
                >
                  <PlayingCard
                    card={play.card}
                    faceDown={isSweeping}
                    // A card played from the rug is face up already
                    flipOnEnter={isOpponentPlay && !document.querySelector(`[data-thrown-card="${play.card.id}"]`)}
                    style={{ width: cardW, height: cardH }}
                  />
                </div>
              </CardFlight>
            </div>
          );
        })}
      </div>
    </div>
  );
};
