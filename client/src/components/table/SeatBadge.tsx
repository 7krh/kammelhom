import React from 'react';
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
import { CardBack, PlayingCard } from '../cards/PlayingCard';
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
  /** Revealed remaining cards around the seat during Free-mode `sawa_pending` */
  sawaRevealedHand?: Card[];
  callout?: Callout;
  canClickToSit?: boolean;
  onSitClick?: () => void;
}

/** The top player's words go above the avatar, or beside it when the top bar is right there. */
const BESIDE_WHEN_LANDSCAPE =
  'left-1/2 -translate-x-1/2 land:bottom-auto land:top-[122px] land:left-[calc(50%+76px)] land:min-w-0 land:translate-x-0';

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
  sawaRevealedHand = [],
  callout,
  canClickToSit,
  onSitClick,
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
                className="absolute shadow-[0_2px_5px_rgba(0,0,0,0.4)] transition-transform duration-300 ease-out"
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

      {/* Circular Avatar with Warm Turn Halo & Live Countdown Ring */}
      <div className="absolute left-1/2 top-[112px] z-20 -translate-x-1/2">
        <div
          className={[
            'relative w-[126px] h-[126px] rounded-full border-4 border-white overflow-hidden shadow-xl flex items-center justify-center transition-shadow duration-200',
            position === 'top' ? 'team-us' : 'team-them',
            isTurn ? 'turn-seat-glow' : '',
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
      <button
        type="button"
        disabled={!canClickToSit}
        onClick={onSitClick}
        className={[
          'seat-plate absolute bottom-0 left-0 z-10 h-[154px] w-full rounded-2xl px-2.5 pb-3 flex flex-col items-center justify-end transition',
          canClickToSit ? 'cursor-pointer hover:brightness-110' : 'cursor-default',
        ].join(' ')}
      >
        <span
          role="img"
          aria-label={player.isBot ? t('كمبيوتر') : t('لاعب')}
          className="mb-1 text-[var(--night-600)]"
        >
          {player.isBot ? <Bot size={32} strokeWidth={2.4} /> : <User size={32} strokeWidth={2.4} />}
        </span>
        <div className="w-full bg-white/95 rounded-full px-1.5 py-0.5 text-[28px] font-bold text-[var(--night-700)] truncate text-center shadow-inner">
          {nameOf(player)}
        </div>
      </button>

      {/* Tabs dropping out from under the plate: contract, then dealer */}
      <div
        className={`absolute inset-x-4 top-[calc(100%-6px)] z-0 flex flex-col ${
          position === 'top'
            ? 'land:top-[226px] land:left-[calc(100%-8px)] land:right-auto land:w-[156px] land:gap-1 land:*:rounded-none land:*:rounded-r-[15px]'
            : ''
        }`}
      >
      {showContractPill && (
        <div
          data-testid="seat-contract-pill"
          className="animate-tab-drop rounded-b-[15px] bg-[#fffaf0] px-2 pt-1 text-[28px] font-bold leading-[42px] text-[var(--night-700)] shadow-[0_4px_8px_rgba(0,0,0,0.3)] flex items-center justify-center gap-1.5"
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
        <div className="animate-tab-drop rounded-b-[15px] team-us px-2 pt-1 text-center text-[28px] font-bold leading-[42px] shadow-[0_4px_8px_rgba(0,0,0,0.3)]">
          {t('الموزع')}
        </div>
      )}
      </div>

      {/* Revealed Face-Up Remaining Cards during Free-mode Sawa */}
      {sawaRevealedHand.length > 0 && (
        <div
          dir="ltr"
          data-testid={`sawa-revealed-${position}`}
          className={`animate-pop-in absolute z-40 pointer-events-none flex items-center justify-center ${position === 'top' ? 'land:top-[342px]!' : ''}`}
          style={{
            top: position === 'top' ? SEAT_HEIGHT + 46 * (Number(showContractPill) + Number(isDealer)) : 160,
            left: position === 'left' ? '210px' : position === 'top' ? '50%' : undefined,
            right: position === 'right' ? '210px' : undefined,
            transform: position === 'top' ? 'translateX(-50%)' : 'none',
          }}
        >
          {sawaRevealedHand.map((c, idx) => (
            <div
              key={c.id}
              style={{
                marginLeft: idx === 0 ? 0 : '-58px',
                transform: `rotate(${(idx - (sawaRevealedHand.length - 1) / 2) * 5}deg)`,
              }}
            >
              <PlayingCard card={c} style={{ width: '116px', height: '172px' }} />
            </div>
          ))}
        </div>
      )}

      {/* What the player says, above the avatar. Side seats grow toward the table, never off the screen. */}
      {callout && (
        <div
          key={callout.id}
          className={`animate-pop-in absolute bottom-[232px] z-40 flex min-w-full w-max justify-center ${
            position === 'left' ? 'left-0' : position === 'right' ? 'right-0' : BESIDE_WHEN_LANDSCAPE
          }`}
        >
          <SayBubble callout={callout} className="text-[36px] whitespace-nowrap" />
          <span
            className={`say-tail ${position === 'top' ? 'land:hidden' : ''}`}
            style={position === 'right' ? { right: SEAT_WIDTH / 2 - 12 } : { left: position === 'left' ? SEAT_WIDTH / 2 - 12 : 'calc(50% - 12px)' }}
          />
        </div>
      )}
    </div>
  );
};
