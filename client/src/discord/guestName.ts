import { t } from '../i18n';

const KEY = 'kammelhom_guest_name';
const WORDS = ['صقر', 'ذيب', 'نمر', 'فهد', 'نجم', 'برق', 'رعد', 'هلال', 'موج', 'غيم', 'جبل', 'نسيم'];

/** Such as "صقر 482". Kept in this browser, so a guest is the same person next time. */
export function guestName(): string {
  const known = localStorage.getItem(KEY);
  if (known) return known;
  const name = `${t(WORDS[Math.floor(Math.random() * WORDS.length)])} ${100 + Math.floor(Math.random() * 900)}`;
  localStorage.setItem(KEY, name);
  return name;
}
