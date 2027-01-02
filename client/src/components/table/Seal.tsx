import React from 'react';
import { SUIT_SYMBOLS, type Suit } from '@kammelhom/engine';
import { dir, t } from '../../i18n';
import { settings, useSettings } from '../../settings';

export type SealLook = 'sun' | 'ashkal' | 'hokm';
const picture = (name: string) => `assets/look/seal-${name}.webp`;
/** The word is cut into the wood, so every language has its own picture. */
const wordPicture = (look: SealLook) => picture(`${look}-${dir() === 'rtl' ? 'ar' : 'en'}`);
export const SEAL_WORDS = { sun: 'صن', ashkal: 'أشكل', hokm: 'حكم' } as const;

export const sealPictures = (): string[] => settings().look === 'clean' ? [] : [...(['sun', 'ashkal', 'hokm'] as const).map(wordPicture), ...['spades', 'hearts', 'diamonds', 'clubs'].map(picture)];

/** A buy is a carved wooden seal: light and open for صن, dark with its suit on a piece of bone for حكم. In the clean look it is a plain label with the same word. */
export const Seal: React.FC<{ look: SealLook; suit?: Suit | null }> = ({ look, suit }) => useSettings().look === 'clean' ? (
  <div dir={dir()} data-seal={look} className="seal">
    <span>{t(SEAL_WORDS[look])}</span>
    {suit && <span className="seal-suit" data-red={suit === 'hearts' || suit === 'diamonds' || undefined}>{SUIT_SYMBOLS[suit]}</span>}
  </div>
) : (
  <div dir={dir()} data-seal={look}>
    <img src={wordPicture(look)} alt={t(SEAL_WORDS[look])} className="seal-wood" />
    {suit && <img src={picture(suit)} alt={suit} className="seal-bone" />}
  </div>
);
