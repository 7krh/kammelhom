import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Card,
  ClientMatchView,
  Seat,
  TrickPlay,
} from '@kammelhom/engine';
import {
  DEAL_FIRST_MS,
  DEAL_REST_MS,
  FIRST_DEAL_PACKETS_MS,
  FLIGHT_MS,
  REST_DEAL_PACKETS_MS,
  Vec,
  centerOf,
  dealStartMs,
  firstDealDelayMs,
  getCardOrigin,
  restDealDelayMs,
  stageScaleOf,
} from '../../animations/cardMotion';
import { soundEngine } from '../../audio/sounds';
import {
  BID_CARD_SLOT,
  PILE_CARD_W,
  PlayedCardSlots,
} from '../../layout/stageAdapter';
import { lieOf } from './WonPiles';
import { CardBack, PlayingCard } from '../cards/PlayingCard';
import { dir, t } from '../../i18n';

interface TrickAreaProps {
  match: ClientMatchView;
  playgroundScale: number;
  cardSlots: PlayedCardSlots;
  tapLabelY: number;
  cardW: number;
  cardH: number;
  /** Seat centres relative to the table centre, in unscaled playground px. */
  seatOffsets: Record<'bottom' | 'right' | 'top' | 'left', Vec>;
  /** Where each player's won tricks lie, in the same px. */
  pileOffsets: Record<TablePosition, Vec>;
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

// The server holds the trick for 380 ms while sweeping: gather into one, then fly to the winner's pile.
const GATHER_MS = 150;
const FLY_AFTER_MS = 100;
const SWEEP_FLY_MS = 250;

/** The shorter way round. */
const turn = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Cards leaving the deck for the three opponents (the viewer's own cards fly into the hand). */
const DealBurst: React.FC<{
  cardsPerSeat: number[];
  delayFor: (cardIndex: number, seatOrder: number) => number;
  seats: { pos: TablePosition; order: number }[];
  seatOffsets: Record<TablePosition, Vec>;
  cardW: number;
  cardH: number;
}> = ({ cardsPerSeat, delayFor, seats, seatOffsets, cardW, cardH }) => (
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
              '--dx': `${seatOffsets[pos].x}px`,
              '--dy': `${seatOffsets[pos].y}px`,
              '--spin': pos === 'left' ? '-200deg' : '200deg',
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
  slot: { cssX: number; cssY: number; cssRotDeg: number };
  playgroundScale: number;
  cardW: number;
  children: React.ReactNode;
}> = ({ cardId, isOwn, seatOffset, slot, playgroundScale, cardW, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let dx = seatOffset.x - slot.cssX;
    let dy = seatOffset.y - slot.cssY;
    let startScale = isOwn ? 1.5 : 0.45;
    let spin = isOwn ? -slot.cssRotDeg : slot.cssRotDeg > 0 ? -50 : 50;
    const origin = getCardOrigin(cardId);
    if (origin) {
      const scale = stageScaleOf(el) * playgroundScale;
      const here = centerOf(el);
      dx = (origin.center.x - here.x) / scale;
      dy = (origin.center.y - here.y) / scale;
      startScale = origin.width / (cardW * scale);
      spin = turn(origin.angle - slot.cssRotDeg);
    }
    // One curve from start to rest: quick off the hand, soft onto the table.
    const anim = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${startScale}) rotate(${spin}deg)` },
        { transform: 'translate(0px, 0px) scale(1) rotate(0deg)' },
      ],
      { duration: isOwn ? FLIGHT_MS.own : FLIGHT_MS.other, easing: 'cubic-bezier(0.3, 0.5, 0.25, 1)' }
    );
    return () => anim.cancel();
    // One flight per card: it runs when the card lands on the table and never again.
  }, []);

  return <div ref={ref}>{children}</div>;
};

/** Played cards sit at `cardSlots`; the bid card sits in the centre. */
export const TrickArea: React.FC<TrickAreaProps> = ({
  match,
  playgroundScale,
  cardSlots,
  tapLabelY,
  cardW,
  cardH,
  seatOffsets,
  pileOffsets,
  won,
  trickReveal,
  sentCard,
  onTakeTrick,
  getRelativePosition,
}) => {
  const round = match.round;
  const lastDealKeyRef = useRef<string>('');
  const lastCompletionKeyRef = useRef<string>('');
  const [dealWave, setDealWave] = useState<'idle' | 'first' | 'rest'>('idle');
  const [floorRevealed, setFloorRevealed] = useState<boolean>(true);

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

  const isTrump = (suit: string) => round.mode === 'hokm' && round.trumpSuit === suit;

  const opponents = ([0, 1, 2, 3] as Seat[])
    .filter((seat) => seat !== match.viewerSeat)
    .map((seat) => ({
      seat,
      pos: getRelativePosition(seat),
      order: (seat - round.dealerSeat + 3) % 4,
    }));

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
        {dealWave !== 'idle' && (
          <div className="relative flex items-center justify-center">
            <CardBack style={{ width: cardW, height: cardH }} />
            <DealBurst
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
            className="animate-pop-in absolute"
            style={{
              transform: `translate(${BID_CARD_SLOT.cssX}px, ${BID_CARD_SLOT.cssY}px) rotate(${BID_CARD_SLOT.cssRotDeg}deg)`,
            }}
          >
            <PlayingCard
              card={round.floorCard}
              flipOnEnter
              glow="unique"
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
  const isSweeping = Boolean(trickReveal?.sweeping);
  const canTapTable =
    (Boolean(trickReveal) && !isSweeping) || match.phase === 'sawa_pending';
  const iAlreadyTapped = Boolean(
    trickReveal?.tappedSeats.includes(match.viewerSeat)
  );
  const iWonTrick = Boolean(
    trickReveal && trickReveal.winnerSeat === match.viewerSeat
  );
  // The trick lands exactly as the pile will show its next card, so the swap cannot be seen.
  let sweepTo = 'translate(0px, 0px) scale(1) rotate(0deg)';
  if (isSweeping && trickReveal) {
    const winner = getRelativePosition(trickReveal.winnerSeat);
    const { x, y } = pileOffsets[winner];
    const lie = lieOf(winner, won[trickReveal.winnerSeat]);
    sweepTo = `translate(${x + lie.x / playgroundScale}px, ${y + lie.y / playgroundScale}px) scale(${PILE_CARD_W / (cardW * playgroundScale)}) rotate(${lie.rot}deg)`;
  }

  return (
    <div
      data-testid="playground-container"
      className="relative flex items-center justify-center"
      style={{ transform: `scale(${playgroundScale})` }}
    >
      {/* +3 Completion Deal Burst */}
      {dealWave === 'rest' && displayedPlays.length === 0 && (
        <div className="relative flex items-center justify-center pointer-events-none">
          <DealBurst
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
          onClick={onTakeTrick}
          aria-label={t('اضغط للمّ الأكلة')}
          className="absolute -inset-[300px] z-40 bg-transparent border-0 cursor-pointer flex items-end justify-center"
        >
          {trickReveal?.isLastTrick ? (
            <span
              dir={dir()}
              style={{ translate: `0 ${tapLabelY}px` }}
              className="say pointer-events-none px-6 rounded-full text-[32px] leading-[50px] font-bold whitespace-nowrap"
            >
              {iAlreadyTapped ? t('تم ✓ بانتظار البقية...') : t('اضغط للمّ الأكلة الأخيرة')}
            </span>
          ) : iWonTrick && trickReveal ? (
            <span
              dir={dir()}
              style={{ translate: `0 ${tapLabelY}px` }}
              className="say pointer-events-none px-6 rounded-full text-[32px] leading-[50px] font-bold whitespace-nowrap"
            >
              {t('اضغط للمّ الأكلة')}
            </span>
          ) : null}
        </button>
      )}

      {/* The trick: gathers, turns face down and flies to the winner's pile */}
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
          const slot = cardSlots[pos];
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
              >
                <div
                  style={{
                    // The winner rises once the last card has landed
                    transition: isSweeping
                      ? `transform ${GATHER_MS}ms ease-out`
                      : `transform 240ms cubic-bezier(0.22, 1, 0.36, 1) ${FLIGHT_MS.other}ms`,
                    transform: isSweeping
                      ? `rotate(${under * 1.5}deg) scale(1)`
                      : `rotate(${slot.cssRotDeg}deg) scale(${isWinnerCard ? 1.08 : 1})`,
                  }}
                >
                  <PlayingCard
                    card={play.card}
                    isTrump={isTrump(play.card.suit)}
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
