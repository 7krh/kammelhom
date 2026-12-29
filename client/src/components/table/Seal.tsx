import React from 'react';
import type { Suit } from '@kammelhom/engine';
import { dir, t } from '../../i18n';

export type SealLook = 'sun' | 'ashkal' | 'hokm';
const picture = (name: string) => `assets/look/seal-${name}.webp`;
/** The word is cut into the wood, so every language has its own picture. */
const wordPicture = (look: SealLook) => picture(`${look}-${dir() === 'rtl' ? 'ar' : 'en'}`);
export const SEAL_WORDS = { sun: 'صن', ashkal: 'أشكل', hokm: 'حكم' } as const;

export const sealPictures = (): string[] => [...(['sun', 'ashkal', 'hokm'] as const).map(wordPicture), ...['spades', 'hearts', 'diamonds', 'clubs'].map(picture)];

/** A buy is a carved wooden seal: light and open for صن, dark with its suit on a piece of bone for حكم. */
export const Seal: React.FC<{ look: SealLook; suit?: Suit | null }> = ({ look, suit }) => (
  <div dir={dir()} data-seal={look}>
    <img src={wordPicture(look)} alt={t(SEAL_WORDS[look])} className="seal-wood" />
    {suit && <img src={picture(suit)} alt={suit} className="seal-bone" />}
  </div>
);
