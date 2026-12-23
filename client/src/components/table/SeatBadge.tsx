import React from 'react';
import { Bot, User } from 'lucide-react';
import {
  Callout,
  DoubleLevel,
  GameMode,
  SUIT_SYMBOLS,
  SeatPlayer,
  Suit,
} from '@kammelhom/engine';
import { CardBack } from '../cards/PlayingCard';
import { SEAT_HEIGHT, SEAT_WIDTH } from '../../layout/stageAdapter';
import { CircularTimer } from './CircularTimer';
import { SayBubble } from './SayBubble';
import { nameOf, t } from '../../i18n';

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
}

/** The top player's words go beside the avatar, because the top bar is right above it. */
const BESIDE_AVATAR = 'top-[122px] left-[calc(50%+76px)]';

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
}) => {
  const visibleBacks = Math.min(cardCount, 8);
  const displaySuit = trumpSuit ?? (isTentativeHokm ? tentativeSuit : null);
  const isRedTrump = displaySuit === 'hearts' || displaySuit === 'diamonds';
  const showContractPill = Boolean(isBuyer && mode) || isTentativeHokm;

  return (
    <div className="relative select-none" style={{ width: SEAT_WIDTH, height: SEAT_HEIGHT }}>
      {/* Fanned Original Kammelhom Card Backs peeking behind nameplate */}
      {visibleBacks > 0 && (
        <div className="absolute left-1/2 top-2 pointer-events-none">
          {Array.from({ length: visibleBacks }).map((_, i) => {
            const mid = (visibleBacks - 1) / 2;
            const offset = i - mid;
            return (
              <CardBack
                key={i}
                className="absolute transition-transform duration-300 ease-out"
                style={{
                  left: '-61px',
                  width: '122px',
                  height: '180px',
                  transformOrigin: '50% 130%',
                  transform: `rotate(${offset * Math.min(5, 21 / (visibleBacks - 1))}deg)`,
                }}
              />
            );
          })}
        </div>
      )}

      {/* Avatar, with the countdown over it during the player's turn */}
      <div className="absolute left-1/2 top-[112px] z-20 -translate-x-1/2">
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
              className="w-full h-full object-cover"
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
      </div>

      {/* Nameplate */}
      <div
        data-turn={isTurn}
        className="seat-plate absolute bottom-0 left-0 z-10 h-[154px] w-full rounded-[22px] px-2 pb-2 flex flex-col items-center justify-end"
      >
        <span
          role="img"
          aria-label={player.isBot ? t('كمبيوتر') : t('لاعب')}
          className="opacity-70"
        >
          {player.isBot ? <Bot size={28} strokeWidth={2.6} /> : <User size={28} strokeWidth={2.6} />}
        </span>
        <div className="-mx-1 w-[calc(100%+8px)] text-[28px] leading-[44px] font-bold truncate text-center">
          {nameOf(player)}
        </div>
      </div>

      {/* Tabs dropping out from under the plate: contract, then dealer */}
      <div
        className={`absolute z-0 flex flex-col ${
          position === 'top'
            ? 'top-[222px] left-[calc(100%-6px)] w-[156px] gap-1.5 *:rounded-none *:rounded-r-[16px]'
            : 'inset-x-3.5 top-[calc(100%-6px)] *:-mt-1 *:pt-1.5'
        }`}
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
      </div>

      {/* What the player says, above the avatar. Side seats grow toward the table, never off the screen. */}
      {callout && (
        <div
          key={callout.id}
          className={`animate-pop-in absolute z-40 flex w-max justify-center ${
            position === 'top' ? BESIDE_AVATAR : `bottom-[232px] min-w-full ${position === 'left' ? 'left-0' : 'right-0'}`
          }`}
        >
          <SayBubble callout={callout} className="text-[36px] whitespace-nowrap" />
          {position !== 'top' && <span className="say-tail" style={{ [position]: SEAT_WIDTH / 2 - 12 }} />}
        </div>
      )}
    </div>
  );
};
