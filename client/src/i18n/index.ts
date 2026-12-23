import { characterNamed, type BotLevel } from '@kammelhom/engine';
import { useSyncExternalStore } from 'react';
import { EN, EN_NAMED, EN_PATTERNS } from './en';

/**
 * Text is written in Arabic everywhere, on the server too, and translated where it is shown.
 * Voices match on the Arabic text, so they stay Arabic in both languages.
 */
export type Lang = 'ar' | 'en';

const KEY = 'kammelhom_lang';
const listeners = new Set<() => void>();
let lang: Lang = 'ar';

function apply(next: Lang): void {
  lang = next;
  if (typeof document === 'undefined') return;
  document.documentElement.lang = next;
  document.documentElement.dir = dir();
}

if (typeof localStorage !== 'undefined') apply(localStorage.getItem(KEY) === 'en' ? 'en' : 'ar');

export function setLang(next: Lang): void {
  localStorage.setItem(KEY, next);
  apply(next);
  listeners.forEach((l) => l());
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => lang
  );
}

export function dir(): 'rtl' | 'ltr' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

/** Adds the English of a part of the game that loads later. */
export function addEnglish(texts: Record<string, string>): void {
  Object.assign(EN, texts);
}

/** English for an Arabic text, or null when there is none. */
export function toEnglish(ar: string): string | null {
  if (EN[ar] !== undefined) return EN[ar];
  // Calls end with "!" or a suit symbol: translate the words before it
  const call = /^(.+?)(!| ?[♠♥♦♣])$/u.exec(ar);
  if (call && EN[call[1]] !== undefined) return EN[call[1]] + call[2];
  for (const [pattern, write] of EN_PATTERNS) {
    const m = pattern.exec(ar);
    if (m) return write(...m.slice(1).map((part) => toEnglish(part) ?? part));
  }
  for (const [pattern, text] of EN_NAMED) {
    if (pattern.test(ar)) return ar.replace(pattern, text);
  }
  return null;
}

/** Computer players have names in both languages; people's names are shown as they wrote them. */
export const nameOf = (p: { name: string; isBot: boolean } | undefined): string => {
  if (!p) return t('لاعب');
  if (!p.isBot) return p.name;
  return (lang === 'en' && characterNamed(p.name)?.nameEn) || t(p.name);
};

/** An Arabic keyboard writes its own digits. */
export const latinDigits = (text: string) =>
  text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660));

const LEVELS: Record<BotLevel, string> = { 1: 'مبتدئ', 2: 'هاوي', 3: 'لعّيب', 4: 'محترف', 5: 'أسطورة' };
export const levelName = (level: BotLevel): string => t(LEVELS[level]);

/** Shows `ar` in the chosen language. `{0}`, `{1}`… are filled with `values`. */
export function t(ar: string, ...values: Array<string | number>): string {
  const text = lang === 'ar' ? ar : (toEnglish(ar) ?? ar);
  return values.length ? text.replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)])) : text;
}
