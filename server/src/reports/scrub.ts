/** Things that could say who a player is or let someone in. Each pattern reads the text only once. */
const PRIVATE: [RegExp, string][] = [
  [/[^\s@<>"']{1,64}@[^\s@<>"']{1,255}/g, '[email]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[address]'],
  [/(?<![\w:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}(?![\w:])/gi, '[address]'],
  // Recovery codes
  [/\b[A-Z0-9]{4}(?:-[A-Z0-9]{4}){3}\b/gi, '[secret]'],
  // The part of a web address that can carry keys
  [/([?#])[^\s)'"]{1,2000}/g, '$1[removed]'],
  [/\bBearer\s+\S{1,2000}/gi, '[secret]'],
  [/\b(token|password|key|code|session)["']?\s{0,3}[=:]\s{0,3}["']?[\w.~+/-]{4,2000}/gi, '$1=[secret]'],
  // Phone numbers and Discord ids
  [/\+?\d[\d -]{7,}\d/g, '[number]'],
  // Tokens are long and mix letters with digits, names of functions do not
  [/(?=[\w-]{0,40}\d)[\w-]{24,}/g, '[token]'],
];

export const scrub = (text: string): string =>
  PRIVATE.reduce((clean, [pattern, instead]) => clean.replace(pattern, instead), text);
