import React from 'react';
import { Card, Rank, Suit } from '@kammelhom/engine';
import { getCourtArtUrl } from './cardAssets';

interface PlayingCardFaceProps {
  card: Card;
  className?: string;
}

const SUIT_COLOR: Record<Suit, string> = {
  spades: '#14171d',
  clubs: '#14171d',
  hearts: '#d51d24',
  diamonds: '#d51d24',
};

/**
 * Classic Kem crisp vector suit glyph centered in [-12..12].
 */
const SuitGlyph: React.FC<{
  suit: Suit;
  x: number;
  y: number;
  scale?: number;
  inverted?: boolean;
  fill?: string;
  opacity?: number;
}> = ({ suit, x, y, scale = 1, inverted = false, fill, opacity = 1 }) => {
  const color = fill ?? SUIT_COLOR[suit];
  const transform = `translate(${x}, ${y}) scale(${scale})${inverted ? ' rotate(180)' : ''}`;

  if (suit === 'spades') {
    return (
      <g transform={transform} fill={color} opacity={opacity}>
        <path d="M 0,-11.6 C -1.9,-8.2 -9.6,-2.1 -9.6,3.1 C -9.6,6.5 -6.8,8.5 -3.9,8.5 C -2.1,8.5 -0.9,7.6 -0.3,6.6 C -0.4,8.7 -1.5,10.2 -3.6,11.4 L 3.6,11.4 C 1.5,10.2 0.4,8.7 0.3,6.6 C 0.9,7.6 2.1,8.5 3.9,8.5 C 6.8,8.5 9.6,6.5 9.6,3.1 C 9.6,-2.1 1.9,-8.2 0,-11.6 Z" />
      </g>
    );
  }

  if (suit === 'hearts') {
    return (
      <g transform={transform} fill={color} opacity={opacity}>
        <path d="M 0,11.0 C -1.8,8.0 -10.0,2.1 -10.0,-3.3 C -10.0,-7.1 -7.2,-10.0 -3.9,-10.0 C -1.8,-10.0 -0.5,-8.8 0,-7.2 C 0.5,-8.8 1.8,-10.0 3.9,-10.0 C 7.2,-10.0 10.0,-7.1 10.0,-3.3 C 10.0,2.1 1.8,8.0 0,11.0 Z" />
      </g>
    );
  }

  if (suit === 'diamonds') {
    return (
      <g transform={transform} fill={color} opacity={opacity}>
        <path d="M 0,-11.5 C 2.1,-6.4 5.1,-2.5 9.0,0 C 5.1,2.5 2.1,6.4 0,11.5 C -2.1,6.4 -5.1,2.5 -9.0,0 C -5.1,-2.5 -2.1,-6.4 0,-11.5 Z" />
      </g>
    );
  }

  // Clubs
  return (
    <g transform={transform} fill={color} opacity={opacity}>
      <circle cx="0" cy="-5.1" r="4.65" />
      <circle cx="-5.3" cy="1.9" r="4.45" />
      <circle cx="5.3" cy="1.9" r="4.45" />
      <circle cx="0" cy="0.6" r="2.75" />
      <path d="M -0.85,2.7 C -0.95,6.9 -2.0,9.6 -4.0,11.2 L 4.0,11.2 C 2.0,9.6 0.95,6.9 0.85,2.7 Z" />
    </g>
  );
};

interface PipSpec {
  x: number;
  y: number;
  inverted?: boolean;
}

/** Authentic Kem balanced pip coordinates with generous breathing room */
const PIP_LAYOUTS: Record<'7' | '8' | '9' | '10', PipSpec[]> = {
  '7': [
    { x: 68, y: 66 },
    { x: 132, y: 66 },
    { x: 100, y: 107 },
    { x: 68, y: 148 },
    { x: 132, y: 148 },
    { x: 68, y: 230, inverted: true },
    { x: 132, y: 230, inverted: true },
  ],
  '8': [
    { x: 68, y: 66 },
    { x: 132, y: 66 },
    { x: 100, y: 107 },
    { x: 68, y: 148 },
    { x: 132, y: 148 },
    { x: 100, y: 189, inverted: true },
    { x: 68, y: 230, inverted: true },
    { x: 132, y: 230, inverted: true },
  ],
  '9': [
    { x: 68, y: 60 },
    { x: 132, y: 60 },
    { x: 68, y: 118 },
    { x: 132, y: 118 },
    { x: 100, y: 148 },
    { x: 68, y: 178, inverted: true },
    { x: 132, y: 178, inverted: true },
    { x: 68, y: 236, inverted: true },
    { x: 132, y: 236, inverted: true },
  ],
  '10': [
    { x: 68, y: 59 },
    { x: 132, y: 59 },
    { x: 100, y: 89 },
    { x: 68, y: 118 },
    { x: 132, y: 118 },
    { x: 68, y: 178, inverted: true },
    { x: 132, y: 178, inverted: true },
    { x: 100, y: 207, inverted: true },
    { x: 68, y: 237, inverted: true },
    { x: 132, y: 237, inverted: true },
  ],
};

/**
 * Original Kammelhom luxury Ace of Spades medallion (zero third-party branding).
 */
const OriginalAceOfSpades: React.FC = () => (
  <g transform="translate(100, 148)">
    {/* Delicate outer gold compass diamond */}
    <path
      d="M 0,-70 L 50,0 L 0,70 L -50,0 Z"
      fill="none"
      stroke="#c79734"
      strokeWidth="1.5"
      opacity="0.55"
    />
    {/* Crisp luxury Spade body */}
    <path
      d="M 0,-54 C -8.5,-38 -45,-9 -45,15 C -45,31 -32,41 -18,41 C -9.5,41 -4,37 -1.5,31 C -2,42 -7,49 -17.5,55 L 17.5,55 C 7,49 2,42 1.5,31 C 4,37 9.5,41 18,41 C 32,41 45,31 45,15 C 45,-9 8.5,-38 0,-54 Z"
      fill="#14171d"
      stroke="#c79734"
      strokeWidth="1.8"
    />
    {/* Inner geometric Sadu-inspired diamond filigree */}
    <path
      d="M 0,-28 L 21,5 L 0,28 L -21,5 Z"
      fill="none"
      stroke="#efd07b"
      strokeWidth="2.1"
    />
    <path d="M 0,-17 L 12.5,5 L 0,19 L -12.5,5 Z" fill="#c79734" />
    <path d="M 0,-9.5 L 5.8,5 L 0,11.5 L -5.8,5 Z" fill="#14171d" />
    <circle cx="0" cy="4.5" r="2.3" fill="#fff4cc" />
  </g>
);

/**
 * Classic Tall Condensed Playing-Card Corner Index (Kem style).
 * Uses condensed geometric numerals tucked cleanly in the corner rail so 8 fanned cards stay 100% legible.
 */
const CornerIndex: React.FC<{ rank: Rank; suit: Suit; inverted?: boolean }> = ({
  rank,
  suit,
  inverted = false,
}) => {
  const color = SUIT_COLOR[suit];
  const isTen = rank === '10';

  return (
    <g transform={inverted ? 'rotate(180 100 148)' : undefined}>
      {isTen ? (
        <g transform="translate(22, 44) scale(0.72, 1.06)">
          <text
            x="0"
            y="0"
            textAnchor="middle"
            fill={color}
            fontFamily="'Bahnschrift Condensed', 'Arial Narrow', 'Roboto Condensed', 'Segoe UI', sans-serif"
            fontWeight="700"
            fontSize="37"
            letterSpacing="-1"
          >
            10
          </text>
        </g>
      ) : (
        <g transform="translate(21, 44) scale(0.84, 1.06)">
          <text
            x="0"
            y="0"
            textAnchor="middle"
            fill={color}
            fontFamily="'Bahnschrift Condensed', 'Arial Narrow', 'Roboto Condensed', 'Segoe UI', sans-serif"
            fontWeight="700"
            fontSize="39"
          >
            {rank}
          </text>
        </g>
      )}
      <SuitGlyph suit={suit} x={21} y={66} scale={1.06} />
    </g>
  );
};

/**
 * Clean 4K-sharp Vector Baloot Card Face (exact 200x296 = 78:116 ratio).
 */
/** Every server update brings new card objects, so the drawing is kept while the card itself is the same. */
export const PlayingCardFace = React.memo(function PlayingCardFace({ card, className = '' }: PlayingCardFaceProps) {
  const { rank, suit } = card;
  const isCourt = rank === 'J' || rank === 'Q' || rank === 'K';
  const isAce = rank === 'A';

  return (
    <svg
      viewBox="0 0 200 296"
      direction="ltr"
      xmlns="http://www.w3.org/2000/svg"
      className={`w-full h-full block select-none ${className}`}
      aria-label={`${rank} ${suit}`}
      role="img"
    >
      {/* Pure Crisp White Card Surface with Hairline Border */}
      <rect
        x="1"
        y="1"
        width="198"
        height="294"
        rx="14"
        fill="#ffffff"
        stroke="#d4d0c7"
        strokeWidth="2"
      />

      {/* Top-Left & Bottom-Right Playing-Card Indices */}
      <CornerIndex rank={rank} suit={suit} />
      <CornerIndex rank={rank} suit={suit} inverted />

      {/* Center Card Artwork */}
      {isAce ? (
        suit === 'spades' ? (
          <OriginalAceOfSpades />
        ) : (
          <SuitGlyph suit={suit} x={100} y={148} scale={3.45} />
        )
      ) : isCourt ? (
        <image
          href={getCourtArtUrl(card)}
          x="33"
          y="39.5"
          width="134"
          height="217"
          preserveAspectRatio="none"
        />
      ) : (
        <g>
          {PIP_LAYOUTS[rank].map((pip, idx) => (
            <SuitGlyph
              key={idx}
              suit={suit}
              x={pip.x}
              y={pip.y}
              scale={1.48}
              inverted={pip.inverted}
            />
          ))}
        </g>
      )}
    </svg>
  );
}, (a, b) => a.card.id === b.card.id && a.className === b.className);
