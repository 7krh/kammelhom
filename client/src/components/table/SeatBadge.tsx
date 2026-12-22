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
import { dir, nameOf, t } from '../../i18n';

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
  const showContractPill = (isBuyer && mode) || isTentativeHokm;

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
                  transform: `rotate(${offset * (visibleBacks > 5 ? 4.6 : 7)}deg)`,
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
          'seat-plate absolute bottom-0 left-0 z-10 h-[154px] w-full rounded-2xl px-3 pb-3 flex flex-col items-center justify-end transition',
          canClickToSit ? 'cursor-pointer hover:brightness-110' : 'cursor-default',
        ].join(' ')}
      >
        <span
          role="img"
          aria-label={player.isBot ? t('كمبيوتر') : t('لاعب')}
          className="mb-1.5 text-[var(--night-600)]"
        >
          {player.isBot ? <Bot size={32} strokeWidth={2.4} /> : <User size={32} strokeWidth={2.4} />}
        </span>
        <div className="w-full bg-white/95 rounded-full px-3 py-1 text-[24px] font-black text-slate-800 truncate text-center shadow-inner">
          {nameOf(player)}
        </div>
      </button>

      {/* Tabs dropping out from under the plate: contract, then dealer */}
      <div className="absolute inset-x-4 top-[calc(100%-6px)] z-0 flex flex-col">
      {showContractPill && (
        <div
          data-testid="seat-contract-pill"
          className="animate-tab-drop rounded-b-[15px] bg-white px-2 pt-1 text-[26px] font-bold leading-[42px] text-slate-900 shadow-[0_4px_8px_rgba(0,0,0,0.3)] flex items-center justify-center gap-1.5"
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
                  ? 'text-red-600 text-[27px] leading-none'
                  : 'text-slate-900 text-[27px] leading-none'
              }
            >
              {SUIT_SYMBOLS[displaySuit]}
            </span>
          )}
          {isBuyer && doubleLevel !== 1 && (
            <span className="text-[20px] font-bold text-orange-600">
              {doubleLevel === 'gahwa' ? t('قهوة') : `×${doubleLevel}`}
            </span>
          )}
        </div>
      )}
      {isDealer && (
        <div className="animate-tab-drop rounded-b-[15px] bg-[#ffe21f] px-2 pt-1 text-center text-[26px] font-bold leading-[42px] text-slate-900 shadow-[0_4px_8px_rgba(0,0,0,0.3)]">
          {t('الموزع')}
        </div>
      )}
      </div>

      {/* Revealed Face-Up Remaining Cards during Free-mode Sawa */}
      {sawaRevealedHand.length > 0 && (
        <div
          dir="ltr"
          data-testid={`sawa-revealed-${position}`}
          className="animate-pop-in absolute z-40 pointer-events-none flex items-center justify-center"
          style={{
            top: position === 'top' ? '350px' : '160px',
            left: position === 'left' ? '210px' : position === 'right' ? '-190px' : '50%',
            transform: position === 'top' ? 'translateX(-50%)' : 'none',
          }}
        >
          {sawaRevealedHand.map((c, idx) => (
            <div
              key={c.id}
              style={{
                marginLeft: idx === 0 ? 0 : '-42px',
                transform: `rotate(${(idx - (sawaRevealedHand.length - 1) / 2) * 5}deg)`,
              }}
            >
              <PlayingCard card={c} style={{ width: '92px', height: '136px' }} />
            </div>
          ))}
        </div>
      )}

      {/* Floating Speech / Bid / Emote Callout — color-accented & clear of played cards */}
      {callout && (
        <div
          key={callout.id}
          dir={dir()}
          className={[
            'animate-pop-in absolute z-40 whitespace-nowrap rounded-2xl say px-7 py-1 text-[33px] font-bold',
            callout.kind === 'ekka'
              ? 'say-ekka'
              : callout.kind === 'double'
                ? 'say-double'
                : '',
            position === 'right'
              ? 'right-full mr-2 top-3'
              : position === 'left'
                ? 'left-full ml-2 top-3'
                : 'left-full ml-2 top-[132px]',
          ].join(' ')}
        >
          {callout.kind !== 'info' && (
            <img
              src="/assets/fx/star-glow.webp"
              alt=""
              draggable={false}
              className="pointer-events-none absolute -inset-4 w-[calc(100%+32px)] h-[calc(100%+32px)] max-w-none object-contain animate-word-burst"
            />
          )}
          <span className="relative z-10">{t(callout.text)}</span>
        </div>
      )}
    </div>
  );
};
