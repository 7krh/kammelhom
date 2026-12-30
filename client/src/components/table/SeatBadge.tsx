import React, { useEffect, useRef, useState } from 'react';
import { Bot, User } from '../Icons';
import {
  Callout,
  Card,
  DoubleLevel,
  GameMode,
  SUIT_SYMBOLS,
  SeatPlayer,
  Suit,
} from '@kammelhom/engine';
import { CardBack } from '../cards/PlayingCard';
import { SEAT_HEIGHT, SEAT_WIDTH } from '../../layout/stageAdapter';
import { CircularTimer } from './CircularTimer';
import { OpenHand } from './OpenHand';
import { Leaving } from '../modals/Leaving';
import { SayBubble } from './SayBubble';
import { Said } from '../social/Said';
import type { Said as SaidNow } from '../social/useSocial';
import { levelName, nameOf, t } from '../../i18n';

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
  const isAway = !player.isBot && !player.connected;

  const showContractPill = Boolean(isBuyer && mode) || isTentativeHokm;

  return (
    <div className="relative select-none" style={{ width: SEAT_WIDTH, height: SEAT_HEIGHT }}>
      {/* Fanned Original Kammelhom Card Backs peeking behind nameplate */}
      {openCards && (
        <OpenHand cards={openCards} place={position} />
      )}
      {onPress && <button type="button" aria-label={t('شف من مكان {0}', nameOf(player))} onClick={onPress} className="absolute inset-0 z-50 cursor-pointer" />}
      {!openCards && visibleBacks > 0 && (
        <div data-fan={position} className="absolute left-1/2 top-1 pointer-events-none">
          {Array.from({ length: visibleBacks }).map((_, i) => {
            const mid = (visibleBacks - 1) / 2;
            const offset = i - mid;
            return (
              <CardBack
                key={i}
                className="absolute transition-transform duration-300 ease-out"
                style={{
                  left: '-69px',
                  width: '138px',
                  height: '204px',
                  transformOrigin: '50% 115%',
                  transform: `rotate(${(position === 'left' ? -1 : 1) * offset * Math.min(7, 34 / (visibleBacks - 1))}deg)`,
                }}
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
            'seat-face relative w-[126px] h-[126px] rounded-full border-4 border-[var(--line)] overflow-hidden flex items-center justify-center transition-transform duration-200',
            position === 'top' ? 'team-us' : 'team-them',
            isTurn ? 'scale-108' : '',
          ].join(' ')}
        >
          {player.avatarUrl ? (
            <img
              src={player.avatarUrl}
              alt={nameOf(player)}
              className={`w-full h-full object-cover ${isAway ? 'opacity-40' : ''}`}
            />
          ) : (
            <span className="text-[50px] font-black">
              {nameOf(player).slice(0, 1)}
            </span>
          )}
          <span className="face-ring" aria-hidden="true" />
          {isTurn && (
            <CircularTimer
              deadlineAt={turnDeadlineAt}
              totalSec={turnTotalSec}
              size={118}
            />
          )}
        </div>
        </div>
      </div>

      {/* Nameplate */}
      <div
        key={who}
        data-turn={isTurn}
        data-computer={player.isBot || undefined}
        data-place={position}
        className={`${isNew ? 'seat-new-plate' : ''} ${isAway ? 'seat-away' : ''} seat-plate seat-tag absolute bottom-0 left-0 z-10 h-[154px] w-full rounded-[22px] px-2 pb-2 flex flex-col items-center justify-end`}
      >
        <span className="seat-kind relative bottom-[0.12em] opacity-85 flex items-center gap-1.5 text-[max(28px,11px*var(--px)/var(--seat,1))] leading-[30px] font-bold">
          <span role="img" aria-label={player.isBot ? t('كمبيوتر') : t('لاعب')}>
            {player.isBot ? <Bot size={28} strokeWidth={2.6} /> : <User size={28} strokeWidth={2.6} />}
          </span>
          {isAway ? t('غير متصل') : player.level && levelName(player.level)}
        </span>
        {/* The padding shows what hangs below the line, the dots of ي; the line itself stays as high as it was */}
        <div dir="auto" className={`relative bottom-[0.2em] -mx-1.5 -my-3 w-[calc(100%+12px)] shrink-0 py-3 ${nameOf(player).length > 10 ? 'font-semibold text-[max(28px,11px*var(--px)/var(--seat,1))]' : 'font-bold text-[max(31px,11px*var(--px)/var(--seat,1))]'} ${/^[\x20-\x7e]{11,}$/.test(nameOf(player)) ? 'tracking-[-0.045em]' : ''} leading-[44px] truncate text-center`}>
          {nameOf(player)}
        </div>
      </div>

      {/* Tabs dropping out from under the plate: contract, then dealer */}
      <div
        className="seat-marks absolute z-0 flex flex-col inset-x-3.5 top-[calc(100%-6px)] *:-mt-1 *:pt-1.5"
      >
      {showContractPill && (
        <div
          data-testid="seat-contract-pill"
          data-mark={displaySuit || mode === 'hokm' ? 'hokm' : 'sun'}
          data-doubled={(isBuyer && Boolean(displaySuit) && doubleLevel !== 1) || undefined}
          data-long={isBuyer && mode === 'hokm' && doubleLevel === 'gahwa'}
          data-bought={Boolean(mode)}
          className={`mark relative z-[1] animate-tab-drop text-[max(29px,11px*var(--px)/var(--seat,1))]`}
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
              className={`mark-suit ${isRedTrump ? 'text-red-600' : ''}`}
            >
              {SUIT_SYMBOLS[displaySuit]}
            </span>
          )}
          {isBuyer && doubleLevel !== 1 && (
            <span className="mark-double">
              {doubleLevel === 'gahwa' ? t('قهوة') : `×${doubleLevel}`}
            </span>
          )}
        </div>
      )}
      {isDealer && (
        <div data-mark="dealer" className="mark relative animate-tab-drop text-[max(29px,11px*var(--px)/var(--seat,1))]">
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
      <Leaving>{callout && (
        <div
          key={callout.id}
          data-says={position}
          className={`absolute z-40 w-max top-[84px] ${position === 'left' ? 'left-[calc(50%+58px)]' : 'right-[calc(50%+58px)]'}`}
        >
          <SayBubble
            callout={callout}
            from={position === 'left' ? 'left' : 'right'}
            className="text-[40px] leading-[64px] whitespace-nowrap"
          />
        </div>
      )}</Leaving>
    </div>
  );
};
