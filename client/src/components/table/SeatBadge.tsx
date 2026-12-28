import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bot, User } from 'lucide-react';
import {
  Callout,
  Card,
  DoubleLevel,
  GameMode,
  SUIT_SYMBOLS,
  SeatPlayer,
  Suit,
} from '@kammelhom/engine';
import { dealFrom, measureThenMove } from '../../animations/cardMotion';
import { isCalm } from '../../animations/useMotion';
import { CardBack, PlayingCard } from '../cards/PlayingCard';
import { SEAT_HEIGHT, SEAT_WIDTH } from '../../layout/stageAdapter';
import { CircularTimer } from './CircularTimer';
import { SayBubble } from './SayBubble';
import { Said } from '../social/Said';
import type { Said as SaidNow } from '../social/useSocial';
import { levelName, nameOf, t } from '../../i18n';

export interface Dealt {
  delayMs: number;
  /** Its place in the packet, from -1 to 1. */
  loose: number;
  /** The bought card: taken off the rug, turning face down on the way. */
  floorCard?: Card;
}

/** One card back in an opponent's fan, dealt there from the pack. */
const HeldCard: React.FC<{ rot: number; dealt: Dealt | null }> = ({ rot, dealt }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [face, setFace] = useState(dealt?.floorCard ?? null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !dealt) return;
    let flight: Animation | null = null;
    const callOff = measureThenMove(() => () => {
      flight = dealFrom(el, dealt.floorCard ? 'floor' : 'pack', rot, dealt.loose * 7, dealt.delayMs, isCalm());
    });
    return () => {
      callOff();
      flight?.cancel();
    };
    // Dealt once, when the card first enters the hand.
  }, []);
  return (
    <div
      className="absolute transition-transform duration-300 ease-out"
      style={{ left: '-69px', width: '138px', height: '204px', transformOrigin: '50% 115%', transform: `rotate(${rot}deg)` }}
    >
      <div ref={ref} className="h-full">
        <CardBack className={face ? 'held-turns-down' : ''} style={{ width: '100%', height: '100%' }} />
        {face && (
          <div className="held-face absolute inset-0" onAnimationEnd={() => setFace(null)}>
            <PlayingCard card={face} style={{ width: '100%', height: '100%' }} />
          </div>
        )}
      </div>
    </div>
  );
};

interface SeatBadgeProps {
  player: SeatPlayer;
  position: 'right' | 'top' | 'left';
  isTurn: boolean;
  turnDeadlineAt: number | null;
  turnTotalSec: number;
  isDealer: boolean;
  isBuyer: boolean;
  isTentativeHokm?: boolean;
  ashkalUsed?: boolean;
  mode: GameMode | null;
  trumpSuit: Suit | null;
  tentativeSuit?: Suit | null;
  doubleLevel: DoubleLevel;
  cardCount: number;
  /** Where this deal's nth card comes from and when; null if it lies in the hand already. */
  deal?: { key: string; of: (n: number) => Dealt | null };
  callout?: Callout;
  said?: SaidNow;
  /** The trick on the table is theirs. */
  wonTrick?: boolean;
  /** Their hand for everybody to see, instead of card backs. */
  openCards?: Card[];
  onPress?: () => void;
}

/** How long it says who just sat down. */
const NEW_PLAYER_MS = 3000;


/**
 * Opponent seat: a large fan of card backs, the avatar with its countdown over it, the nameplate,
 * and tabs that drop out from under the plate (contract, dealer).
 */
export const SeatBadge: React.FC<SeatBadgeProps> = ({
  player,
  position,
  isTurn,
  turnDeadlineAt,
  turnTotalSec,
  isDealer,
  isBuyer,
  isTentativeHokm = false,
  ashkalUsed = false,
  mode,
  trumpSuit,
  tentativeSuit = null,
  doubleLevel,
  cardCount,
  deal,
  callout,
  said,
  wonTrick = false,
  openCards,
  onPress,
}) => {
  const visibleBacks = Math.min(cardCount, 8);
  const displaySuit = trumpSuit ?? (isTentativeHokm ? tentativeSuit : null);
  const isRedTrump = displaySuit === 'hearts' || displaySuit === 'diamonds';
  const who = `${player.isBot ? 'computer' : 'person'}-${player.id}-${player.name}`;
  const satBefore = useRef(who);
  const isNew = satBefore.current !== who;
  const [newcomer, setNewcomer] = useState(false);
  useEffect(() => {
    if (!isNew) return;
    setNewcomer(true);
    const id = window.setTimeout(() => setNewcomer(false), NEW_PLAYER_MS);
    return () => window.clearTimeout(id);
  }, [who]);
  /** Cards that came before are not dealt again. */
  const had = useRef({ key: '', cards: 0 });
  useEffect(() => {
    had.current = { key: deal?.key ?? '', cards: cardCount };
  }, [deal?.key, cardCount]);
  const isAway = !player.isBot && !player.connected;

  const showContractPill = Boolean(isBuyer && mode) || isTentativeHokm;

  return (
    <div className="relative select-none" style={{ width: SEAT_WIDTH, height: SEAT_HEIGHT }}>
      {/* Fanned Original Kammelhom Card Backs peeking behind nameplate */}
      {openCards && (
        <div data-testid="open-hand" className="seat-open-hand" data-place={position} dir="ltr">
          {openCards.map((c) => (
            <span key={c.id} data-red={c.suit === 'hearts' || c.suit === 'diamonds' || undefined}>{c.rank}{SUIT_SYMBOLS[c.suit]}</span>
          ))}
        </div>
      )}
      {onPress && <button type="button" aria-label={t('شف من مكان {0}', nameOf(player))} onClick={onPress} className="absolute inset-0 z-50 cursor-pointer" />}
      {!openCards && visibleBacks > 0 && (
        <div className="absolute left-1/2 top-1 pointer-events-none">
          {Array.from({ length: visibleBacks }).map((_, i) => {
            const mid = (visibleBacks - 1) / 2;
            const offset = i - mid;
            return (
              <HeldCard
                key={`${deal?.key}-${i}`}
                rot={(position === 'left' ? -1 : 1) * offset * (visibleBacks > 1 ? Math.min(7, 34 / (visibleBacks - 1)) : 0)}
                dealt={had.current.key === deal?.key && i < had.current.cards ? null : (deal?.of(i) ?? null)}
              />
            );
          })}
        </div>
      )}

      {/* Avatar, with the countdown over it during the player's turn */}
      <div className="absolute left-1/2 top-[112px] z-20 -translate-x-1/2">
        <div key={who} className={`${isNew ? 'seat-new-face' : ''} ${wonTrick ? 'seat-nod' : ''}`}>
        <div
          className={[
            'relative w-[126px] h-[126px] rounded-full border-4 border-[var(--line)] overflow-hidden flex items-center justify-center transition-transform duration-200',
            position === 'top' ? 'team-us' : 'team-them',
            isTurn ? 'scale-108' : '',
          ].join(' ')}
        >
          {player.avatarUrl ? (
            <img
              src={player.avatarUrl}
              alt={player.name}
              className={`w-full h-full object-cover ${isAway ? 'opacity-40' : ''}`}
            />
          ) : (
            <span className="text-[50px] font-black">
              {nameOf(player).slice(0, 1)}
            </span>
          )}
          {isTurn && (
            <CircularTimer
              deadlineAt={turnDeadlineAt}
              totalSec={turnTotalSec}
              size={118}
            />
          )}
        </div>
        <span className="face-ring" aria-hidden="true" />
        </div>
      </div>

      {/* Nameplate */}
      <div
        key={who}
        data-turn={isTurn}
        className={`${isNew ? 'seat-new-plate' : ''} ${isAway ? 'seat-away' : ''} seat-plate absolute bottom-0 left-0 z-10 h-[154px] w-full rounded-[22px] px-2 pb-2 flex flex-col items-center justify-end`}
      >
        <span className="seat-kind opacity-70 flex items-center gap-1.5 text-[28px] leading-[30px] font-bold">
          <span role="img" aria-label={player.isBot ? t('كمبيوتر') : t('لاعب')}>
            {player.isBot ? <Bot size={28} strokeWidth={2.6} /> : <User size={28} strokeWidth={2.6} />}
          </span>
          {isAway ? t('غير متصل') : player.level && levelName(player.level)}
        </span>
        <div dir="auto" className="-mx-1 w-[calc(100%+8px)] text-[28px] leading-[44px] font-bold truncate text-center">
          {nameOf(player)}
        </div>
      </div>

      {/* Tabs dropping out from under the plate: contract, then dealer */}
      <div
        className="absolute z-0 flex flex-col inset-x-3.5 top-[calc(100%-6px)] *:-mt-1 *:pt-1.5"
      >
      {showContractPill && (
        <div
          data-testid="seat-contract-pill"
          className="relative z-[1] animate-tab-drop rounded-b-[16px] border-4 border-[var(--line)] bg-[#fff4da] px-2 text-[29px] font-bold leading-[42px] text-[var(--night-700)] flex items-center justify-center gap-1.5"
        >
          <span>
            {isTentativeHokm && !mode
              ? t('حكم')
              : ashkalUsed
                ? t('أشكل')
                : mode === 'sun'
                  ? t('صن')
                  : t('حكم')}
          </span>
          {(mode === 'hokm' || (isTentativeHokm && !mode)) && displaySuit && (
            <span
              className={
                isRedTrump
                  ? 'text-red-600 leading-none'
                  : 'leading-none'
              }
            >
              {SUIT_SYMBOLS[displaySuit]}
            </span>
          )}
          {isBuyer && doubleLevel !== 1 && (
            <span className="text-[26px] text-[#8a5a08]">
              {doubleLevel === 'gahwa' ? t('قهوة') : `×${doubleLevel}`}
            </span>
          )}
        </div>
      )}
      {isDealer && (
        <div className="animate-tab-drop rounded-b-[16px] border-4 border-[var(--line)] bg-[var(--night-500)] px-2 text-center text-[29px] font-bold leading-[42px] text-[var(--night-ink)]">
          {t('الموزع')}
        </div>
      )}
      {newcomer && (
        <div role="status" className="animate-tab-drop rounded-b-[16px] border-4 border-[var(--line)] bg-[#eab43c] px-1 text-center text-[25px] font-bold leading-[42px] text-[#2c1e04] whitespace-nowrap">
          {player.isBot ? t('دخل كمبيوتر') : t('دخل لاعب')}
        </div>
      )}
      </div>

      <Said said={said} call={callout} place={position} />

      {/* What the player says, beside the avatar and toward the table */}
      {callout && (
        <div
          key={callout.id}
          className={`animate-pop-in absolute z-40 w-max top-[84px] ${position === 'left' ? 'left-[calc(50%+58px)]' : 'right-[calc(50%+58px)]'}`}
        >
          <SayBubble
            callout={callout}
            className={`text-[40px] leading-[64px] whitespace-nowrap ${position === 'left' ? 'rounded-bl-none' : 'rounded-br-none'}`}
          />
        </div>
      )}
    </div>
  );
};
