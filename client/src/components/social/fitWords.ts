/**
 * Cuts the piece to its words: they are at most as many lines as fit, end with a whole word,
 * and leave no empty room at the end of the lines. `data-lines` says when there is more than one.
 */
export function fitWords(words: HTMLElement, text: string, piece: HTMLElement): void {
  piece.style.animation = 'none'; // measured lying straight
  words.style.width = '';
  words.textContent = text;
  const range = document.createRange();
  const scale = words.getBoundingClientRect().width / words.offsetWidth;
  const lineHeight = parseFloat(getComputedStyle(words).lineHeight);
  // Not scrollHeight: tall Arabic letters stand out of a line that fits
  const linesOf = () => {
    range.selectNodeContents(words);
    const below = range.getBoundingClientRect().height - (range.getClientRects()[0]?.height ?? 0);
    return Math.round(below / scale / lineHeight) + 1;
  };
  const isCut = () => linesOf() > Math.floor(words.clientHeight / lineHeight + 0.1);

  let kept = text.trim();
  while (kept.length > 1 && isCut()) {
    // The last word, or the last letter of one endless word
    kept = /\s/.test(kept) ? kept.replace(/\s+\S*$/u, '') : kept.slice(0, -1);
    words.textContent = `${kept.replace(/[\s،,.؟?!:؛;-]+$/u, '')}…`;
  }
  piece.dataset.lines = linesOf() > 1 ? 'many' : 'one';
  const share = range.getBoundingClientRect().width / words.getBoundingClientRect().width;
  words.style.width = `${Math.ceil(share * words.offsetWidth) + 1}px`;
  piece.style.animation = '';
}
