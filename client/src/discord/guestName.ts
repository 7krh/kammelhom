const KEY = 'kammelhom_guest';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** One letter and four digits, such as "K4821". Kept in this browser, so a guest is the same person next time. */
export function guestName(): string {
  const known = localStorage.getItem(KEY);
  if (known) return known;
  const name = `${LETTERS[Math.floor(Math.random() * LETTERS.length)]}${1000 + Math.floor(Math.random() * 9000)}`;
  localStorage.setItem(KEY, name);
  return name;
}
