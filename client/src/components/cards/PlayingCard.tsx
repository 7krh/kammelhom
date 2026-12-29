import React, { useState } from 'react';
import { Card, SUIT_NAMES_AR } from '@kammelhom/engine';
import { DEFAULT_CARD_BACK } from './cardAssets';
import { PlayingCardFace } from './PlayingCardFace';
import { t } from '../../i18n';
import { SUN, isStill } from '../../animations/cardMotion';

/** The sun stays up left however a card is turned: which way its thick edge and its shadow fall, seen from the card. */
export function lampOn(deg: number): React.CSSProperties {
  const a = (deg * Math.PI) / 180;
  const x = SUN.x * Math.cos(a) + SUN.y * Math.sin(a);
  const y = SUN.y * Math.cos(a) - SUN.x * Math.sin(a);
  return { '--lx': x.toFixed(3), '--ly': y.toFixed(3), '--lie': `${deg}deg` } as React.CSSProperties;
}

/** Where in the sheet of paper this card was cut out, so no two look the same. */
export const cutOf = ({ id }: Card) => {
  const n = [...id].reduce((sum, letter) => sum * 7 + letter.charCodeAt(0), 0);
  return { '--cut': `${(n * 37) % 101}% ${(n * 61) % 101}%` } as React.CSSProperties;
};

export interface PlayingCardProps {
  card?: Card;
  /** Explicit front artwork URL (defaults to sliced 32-card Baloot WebP face for `card`) */
  frontImage?: string;
  /** Explicit back artwork URL (defaults to original Kammelhom Sadu/cream/gold/dark back) */
  backImage?: string;
  /** When true, displays `backImage` (face-down, dealing, flying, or trick sweep) */
  faceDown?: boolean;
  /** Plays a back-to-front reveal flip upon mount */
  flipOnEnter?: boolean;
  /** Exact 78:116 aspect-preserving size presets */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'trick' | 'hand';
  /** The face with the huge number, for cards under about 55 px on the screen */
  small?: boolean;
  selectable?: boolean;
  /** Given for cards in the hand: whether this one lies in the shade because it may not be played. */
  dimmed?: boolean;
  selected?: boolean;
  onClick?: () => void;
  /** Pointer-down hook, fired as the card is pressed. */
  onPointerDown?: () => void;
  style?: React.CSSProperties;
  className?: string;
}

/**
 * Every size preserves the verified 78:116 (~0.6724) card face aspect ratio.
 * Cards are never stretched or cropped.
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
  small = size === 'xs' || size === 'sm',
  selectable = false,
  dimmed,
  selected = false,
  onClick,
  onPointerDown,
  style,
  className = '',
}) => {
  const resolvedFront = frontImage;

  // 3D only while turning over: a card at rest in a 3D layer is drawn soft.
  const [turning, setTurning] = useState(flipOnEnter && !faceDown && !isStill());
  const flat = !faceDown && !turning;

  const altText = faceDown
    ? t('ظهر ورقة كمّلهم')
    : card
      ? `${card.rank} ${t(SUIT_NAMES_AR[card.suit])}`
      : t('ورقة لعب');

  return (
    <button
      type="button"
      aria-label={altText}
      onClick={onClick}
      onPointerDown={onPointerDown}
      disabled={!onClick}
      style={style}
      className={[
        'relative inline-block select-none transition-[translate,scale,opacity] duration-150 bg-transparent border-0 p-0',
        flat ? '' : 'card-flip-scene',
        selectable
          ? 'cursor-pointer active:scale-95'
          : 'cursor-default',
        selected ? '-translate-y-7 z-40' : '',
        dimmed ? 'hover:translate-y-0' : '',
        SIZE_CLASSES[size],
        size === 'xs' || size === 'sm' ? 'card-thin' : '',
        className,
      ].join(' ')}
      dir="ltr"
    >
      {/* 3D Flip Card Body holding independent frontImage and backImage */}
      <span
        // A little later, so an opponent's card has landed when it leaves its 3D layer
        onAnimationEnd={() => window.setTimeout(() => setTurning(false), 120)}
        className={[
          'pointer-events-none relative z-10 block w-full h-full rounded-[inherit] card-flip-inner',
          faceDown ? 'card-is-flipped' : '',
          flat ? 'card-flat' : '',
          turning && !faceDown ? 'animate-card-reveal-flip' : '',
        ].join(' ')}
      >
        {/* Front Face (the drawn face by default, or explicit frontImage override) */}
        <span className="card-face card-face-front rounded-[inherit] overflow-hidden" style={card && cutOf(card)}>
          {resolvedFront ? (
            <img
              src={resolvedFront}
              alt={altText}
              draggable={false}
              className="w-full h-full object-contain block"
            />
          ) : card ? (
            <PlayingCardFace card={card} small={small} />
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
        {!flat && <span className="card-face card-face-back rounded-[inherit] overflow-hidden p-px">
          <img
            src={backImage}
            alt=""
            draggable={false}
            className="w-full h-full object-cover block"
          />
        </span>}
      </span>
      {dimmed !== undefined && <span className="card-shade" data-on={dimmed || undefined} />}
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
        'card-back overflow-hidden p-[3px]',
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
    >
      <img
        src={backImage}
        alt=""
        draggable={false}
        className="w-full h-full object-cover block"
      />
    </div>
  );
};
