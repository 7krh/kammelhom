/** Bad words, and names that only the people who run the game may carry. Short on purpose: a person decides the rest. */

/** Found anywhere in a word. */
const ANYWHERE = ['fuck', 'nigger', 'nigga', 'faggot', 'bitch', 'whore', 'motherf', 'asshole', 'شرموط', 'شراميط', 'قحبه', 'قحاب', 'منيوك', 'منايك', 'كسمك', 'كساختك', 'كسختك'];
/** Only as a whole word: they are also part of good ones, such as زبدة. */
const WHOLE = new Set([
  'shit', 'cunt', 'slut', 'dick', 'cock', 'pussy', 'porn', 'sex', 'rape', 'nazi', 'hitler', 'fag',
  'كس', 'كسك', 'كسها', 'كسم', 'زب', 'زبي', 'زبك', 'زبه', 'طيز', 'طيزك', 'نيك', 'نيكك', 'انيك', 'انيكك', 'ينيك', 'ينيكك', 'تنيك',
  'منيك', 'متناك', 'متناكه', 'قحب', 'خنيث', 'ديوث', 'عرص', 'معرص', 'سكس',
]);
/** Added on the admin page, written like `plain` writes them. */
let extra = new Set<string>();
const OURS = ['kammelhom', 'كملهم'];
const OURS_WHOLE = new Set(['admin', 'administrator', 'moderator', 'support', 'official', 'ادمن', 'الادمن', 'المشرف', 'الاداره']);

const LOOKALIKES: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's',
  أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ى: 'ي', ة: 'ه', ک: 'ك', ی: 'ي',
};
const plain = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{M}\p{Cf}\u0640]/gu, '')
    .replace(/./gu, (c) => LOOKALIKES[c] ?? c);

const WORD = /[\p{L}\p{M}\p{N}\p{Cf}@$]+/gu;
/** Letters held down: "fuuuck" */
const spellings = (clean: string): string[] => [clean, clean.replace(/(.)\1{2,}/gu, '$1'), clean.replace(/(.)\1{2,}/gu, '$1$1')];

/** Whether `text` can be one of the added words: a single word that has at least two letters. */
export const isOneWord = (text: string): boolean => text.match(WORD)?.[0] === text && [...plain(text)].length >= 2;

export function setExtraWords(words: readonly string[]): void {
  extra = new Set(words.flatMap((w) => spellings(plain(w))));
}

function isBad(word: string): boolean {
  const isWhole = (w: string) => WHOLE.has(w) || extra.has(w);
  return spellings(plain(word)).some(
    (w) => ANYWHERE.some((bad) => w.includes(bad)) || isWhole(w) || isWhole(w.replace(/^(يا|ال)/, ''))
  );
}

/** Chat: every bad word becomes three stars. */
export const withoutBadWords = (text: string): string => text.replace(WORD, (word) => (isBad(word) ? '***' : word));

/** Whether a player may be called this. */
export function isFineName(name: string): boolean {
  const words = name.match(WORD) ?? [];
  const joined = plain(words.join(''));
  // Single letters with something between them: "f.u.c.k"
  const isSpelled = words.length > 2 && words.every((w) => plain(w).length === 1);
  if (words.some(isBad) || (isSpelled && isBad(joined))) return false;
  return !OURS.some((ours) => joined.includes(ours)) && !words.some((w) => OURS_WHOLE.has(plain(w)));
}

/** The name, or nothing if it is a bad one: then the player is just "player". */
export const fineName = (name: string): string => (isFineName(name) ? name : '');
