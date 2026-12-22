import React, { useState } from 'react';
import { Card } from '@kammelhom/engine';
import { useMotion } from '../../animations/useMotion';
import { DEFAULT_CARD_BACK } from './cardAssets';
import { PlayingCardFace } from './PlayingCardFace';
import { t } from '../../i18n';

export type CardGlowMode = 'none' | 'trump' | 'winner' | 'unique';

export interface PlayingCardProps {
  card?: Card;
  /** Explicit front artwork URL (defaults to sliced 32-card Baloot WebP face for `card`) */
  frontImage?: string;
  /** Explicit back artwork URL (defaults to original Kammelhom Sadu/cream/gold/dark back) */
  backImage?: string;
  /** When true, displays `backImage` (face-down, dealing, flying, or trick sweep) */
  faceDown?: boolean;
  /** Plays a crisp back-to-front reveal flip upon mount */
  flipOnEnter?: boolean;
  /** Exact 78:116 aspect-preserving size presets — zoomed-in bold proportions */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'trick' | 'hand';
  isTrump?: boolean;
  glow?: CardGlowMode;
  selectable?: boolean;
  dimmed?: boolean;
  selected?: boolean;
  onClick?: () => void;
  /** Pointer-down hook, fired as the card is pressed. */
  onPointerDown?: () => void;
  style?: React.CSSProperties;
  className?: string;
}

/**
 * Every size strictly preserves the verified 78:116 (~0.6724) card face aspect ratio.
 * Zoomed-in proportions match bold table presence with zero stretching or cropping.
 */
const SIZE_CLASSES: Record<NonNullable<PlayingCardProps['size']>, string> = {
  xs: 'w-[38px] h-[56px] rounded-[4px]',
  sm: 'w-[52px] h-[77px] rounded-[6px]',
  md: 'w-[78px] h-[116px] sm:w-[90px] sm:h-[134px] rounded-[8px]',
  lg: 'w-[88px] h-[131px] sm:w-[104px] sm:h-[155px] rounded-[9px]',
  trick: 'w-[88px] h-[131px] sm:w-[106px] sm:h-[158px] lg:w-[114px] lg:h-[170px] rounded-[9px]',
  hand: 'w-[88px] h-[131px] sm:w-[110px] sm:h-[164px] lg:w-[120px] lg:h-[178px] rounded-[10px]',
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  frontImage,
  backImage = DEFAULT_CARD_BACK,
  faceDown = false,
  flipOnEnter = false,
  size = 'hand',
  isTrump = false,
  glow = 'none',
  selectable = false,
  dimmed = false,
  selected = false,
  onClick,
  onPointerDown,
  style,
  className = '',
}) => {
  const resolvedFront = frontImage;
  const resolvedGlow: CardGlowMode =
    glow !== 'none' ? glow : isTrump && !faceDown ? 'trump' : 'none';

  const showAnimatedGlow = resolvedGlow === 'winner' || resolvedGlow === 'unique';
  const glowSpeed = resolvedGlow === 'winner' ? 2 : 1;
  const beamsRef = useMotion<HTMLImageElement>('cardRays', showAnimatedGlow, glowSpeed);
  const backGlowRef = useMotion<HTMLImageElement>('cardGlow', showAnimatedGlow, glowSpeed);

  // 3D only while turning over: a card at rest in a 3D layer is drawn soft.
  const [turning, setTurning] = useState(flipOnEnter && !faceDown);
  const flat = !faceDown && !turning;

  const altText = faceDown
    ? t('ظهر ورقة كمّلهم')
    : card
      ? `${card.rank} ${card.suit}`
      : t('ورقة لعب');

  return (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={onPointerDown}
      disabled={!onClick}
      style={style}
      className={[
        'relative inline-block select-none transition-all duration-150 bg-transparent border-0 p-0',
        flat ? '' : 'card-flip-scene',
        selectable
          ? 'cursor-pointer hover:-translate-y-6 hover:z-40 active:scale-95'
          : 'cursor-default',
        selected ? '-translate-y-7 z-40' : '',
        dimmed ? 'opacity-55 brightness-75 hover:translate-y-0' : '',
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
      dir="ltr"
    >
      {/* Non-destructive glow layer BEHIND the card (never replaces card artwork) */}
      {showAnimatedGlow && (
        <span className="pointer-events-none absolute -inset-4 z-0 flex items-center justify-center">
          <img
            ref={beamsRef}
            src="/assets/fx/halo-shine.webp"
            alt=""
            draggable={false}
            className="absolute w-[155%] h-[155%] max-w-none object-contain opacity-85 mix-blend-screen"
          />
          <img
            ref={backGlowRef}
            src="/assets/fx/card-glow.webp"
            alt=""
            draggable={false}
            className="absolute w-[128%] h-[128%] max-w-none object-contain opacity-95 drop-shadow-[0_0_14px_rgba(250,204,21,0.95)]"
          />
        </span>
      )}

      {/* Subtle gold halo for Trump cards without altering card face art */}
      {resolvedGlow === 'trump' && (
        <span
          className="pointer-events-none absolute -inset-[2px] rounded-[inherit] ring-2 ring-amber-400/85 shadow-[0_0_12px_rgba(251,191,36,0.5)] z-0"
          aria-hidden="true"
        />
      )}

      {/* 3D Flip Card Body holding independent frontImage and backImage */}
      <span
        onAnimationEnd={() => setTurning(false)}
        className={[
          'pointer-events-none relative z-10 block w-full h-full rounded-[inherit] card-flip-inner',
          faceDown ? 'card-is-flipped' : '',
          flat ? 'card-flat' : '',
          turning && !faceDown ? 'animate-card-reveal-flip' : '',
        ].join(' ')}
      >
        {/* Front Face (4K-sharp Vector HD SVG by default, or explicit frontImage override) */}
        <span className="card-face card-face-front rounded-[inherit] overflow-hidden bg-white shadow-[0_6px_16px_rgba(0,0,0,0.4)]">
          {resolvedFront ? (
            <img
              src={resolvedFront}
              alt={altText}
              draggable={false}
              className="w-full h-full object-contain block"
            />
          ) : card ? (
            <PlayingCardFace card={card} />
          ) : (
            <img
              src={backImage}
              alt={altText}
              draggable={false}
              className="w-full h-full object-cover block"
            />
          )}
        </span>

        {/* Back Face (Original Kammelhom Sadu/Cream/Gold/Dark Back) */}
        {!flat && <span className="card-face card-face-back rounded-[inherit] overflow-hidden shadow-[0_5px_14px_rgba(0,0,0,0.38)] border border-[#f5e7cc]/80">
          <img
            src={backImage}
            alt={t('ظهر ورقة كمّلهم')}
            draggable={false}
            className="w-full h-full object-cover block"
          />
        </span>}
      </span>
    </button>
  );
};

export const CardBack: React.FC<{
  size?: 'xs' | 'sm' | 'md' | 'lg';
  backImage?: string;
  className?: string;
  style?: React.CSSProperties;
}> = ({ size = 'sm', backImage = DEFAULT_CARD_BACK, className = '', style }) => {
  return (
    <div
      style={style}
      className={[
        'overflow-hidden border border-[#f5e7cc]/85 bg-[#2a221c] shadow-[0_3px_9px_rgba(0,0,0,0.35)]',
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
    >
      <img
        src={backImage}
        alt={t('ظهر ورقة كمّلهم')}
        draggable={false}
        className="w-full h-full object-cover block"
      />
    </div>
  );
};
