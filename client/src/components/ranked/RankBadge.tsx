import React from 'react';
import type { RankId } from '@kammelhom/engine';

const INK = '#17110d';
const GOLD = '#e3ac36';
const CREAM = '#f8ebcf';

/** One shape per rank, all cut from the rug: tent, tile, star, cross, cut stone, stepped diamond, sun, crown. */
const SHAPES: Record<RankId, React.ReactNode> = {
  bronze: (
    <>
      <path d="M32 7 59 55H5z" fill="#a8713a" />
      <path d="M32 22 48 50H16z" fill={INK} stroke="none" />
      <path d="M32 31 43 50H21z" fill="#d9a566" stroke="none" />
      <path d="M32 40 38 50H26z" fill={INK} stroke="none" />
    </>
  ),
  silver: (
    <>
      <path d="M8 8h48v48H8z" fill="#cbbfa8" />
      <path d="M32 12 52 32 32 52 12 32z" fill={INK} stroke="none" />
      <path d="M32 20 44 32 32 44 20 32z" fill="#efe6d3" stroke="none" />
      <path d="M32 27 37 32 32 37 27 32z" fill={INK} stroke="none" />
      <path d="M12 12h9l-9 9zM52 12v9l-9-9zM52 52h-9l9-9zM12 52v-9l9 9z" fill="#7d7160" stroke="none" />
    </>
  ),
  gold: (
    <>
      <path d="M32 3 40.5 11.5H52.5V23.5L61 32 52.5 40.5V52.5H40.5L32 61 23.5 52.5H11.5V40.5L3 32 11.5 23.5V11.5H23.5z" fill={GOLD} />
      <path d="M32 13 51 32 32 51 13 32z" fill={INK} stroke="none" />
      <path d="M32 19 45 32 32 45 19 32z" fill={GOLD} stroke="none" />
      <path d="M32 26 38 32 32 38 26 32z" fill={CREAM} stroke="none" />
    </>
  ),
  platinum: (
    <>
      <path d="M32 2 43 13 32 24 21 13zM32 40 43 51 32 62 21 51zM13 21 24 32 13 43 2 32zM51 21 62 32 51 43 40 32z" fill={GOLD} />
      <path d="M32 14 50 32 32 50 14 32z" fill={CREAM} />
      <path d="M32 22 42 32 32 42 22 32z" fill={INK} stroke="none" />
      <path d="M32 27 37 32 32 37 27 32z" fill={GOLD} stroke="none" />
      <path d="M32 6 36 10 32 14 28 10zM32 50 36 54 32 58 28 54zM10 28 14 32 10 36 6 32zM54 28 58 32 54 36 50 32z" fill={INK} stroke="none" />
    </>
  ),
  emerald: (
    <>
      <path d="M20 3h24l17 17v24L44 61H20L3 44V20z" fill="#4f9474"/>
      <path d="M24 12h16l12 12v16L40 52H24L12 40V24z" fill={INK} stroke="none"/>
      <path d="M27 18h10l9 9v10l-9 9H27l-9-9V27z" fill="#a9d3bd" stroke="none"/>
      <path d="M32 22 42 32 32 42 22 32z" fill={INK} stroke="none"/>
      <path d="M32 27 37 32 32 37 27 32z" fill={GOLD} stroke="none"/>
    </>
  ),
  diamond: (
    <>
      <path d="M25 3h14v8h8v7h7v7h7v14h-7v7h-7v7h-8v8H25v-8h-8v-7h-7v-7H3V25h7v-7h7v-7h8z" fill={CREAM} />
      <path d="M32 9 55 32 32 55 9 32z" fill={INK} stroke="none" />
      <path d="M32 15 49 32 32 49 15 32z" fill={GOLD} stroke="none" />
      <path d="M32 22 42 32 32 42 22 32z" fill={CREAM} stroke="none" />
      <path d="M32 27 37 32 32 37 27 32z" fill={INK} stroke="none" />
    </>
  ),
  elite: (
    <>
      <path d="M32 1 39 14 53 11 50 25 63 32 50 39 53 53 39 50 32 63 25 50 11 53 14 39 1 32 14 25 11 11 25 14z" fill={GOLD}/>
      <path d="M32 12 52 32 32 52 12 32z" fill={INK} stroke="none"/>
      <path d="M32 17 47 32 32 47 17 32z" fill={CREAM} stroke="none"/>
      <path d="M22 38V27l5 4 5-8 5 8 5-4v11z" fill={INK} stroke="none"/>
    </>
  ),
  kammelhom: (
    <>
      <path d="M4 17 18 30 32 5 46 30 60 17 54 59H10z" fill={GOLD} />
      <path d="M32 18 41 32 32 43 23 32z" fill={INK} stroke="none" />
      <path d="M32 25 37 32 32 38 27 32z" fill={CREAM} stroke="none" />
      <path d="M11 46h42l-1 9H12z" fill={INK} stroke="none" />
      <path d="M13 54l5-7 5 7zM22.5 54l5-7 5 7zM32 54l5-7 5 7zM41.5 54l5-7 5 7z" fill={CREAM} stroke="none" />
      <path d="M4 12l4.5 4.5L4 21-.5 16.5zM60 12l4.5 4.5L60 21l-4.5-4.5zM32-1l5 5-5 5-5-5z" fill={CREAM} />
    </>
  ),
};

/** A rank's badge. Without a rank: the same place, still empty. */
export const RankBadge: React.FC<{ rank: RankId | null; className?: string }> = ({ rank, className = 'w-9 h-9' }) => (
  <svg viewBox="-3 -5 70 70" className={`shrink-0 ${className}`} aria-hidden="true" strokeLinejoin="round">
    {rank ? (
      <g stroke={INK} strokeWidth="2.5">
        {SHAPES[rank]}
      </g>
    ) : (
      <g fill="none" strokeWidth="2.5" stroke="#8f7a5a">
        <path strokeDasharray="5 4" d="M32 5 59 32 32 59 5 32z" />
        <path d="M32 24 40 32 32 40 24 32z" />
      </g>
    )}
  </svg>
);
