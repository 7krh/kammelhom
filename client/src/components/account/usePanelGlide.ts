import { useLayoutEffect, useRef } from 'react';
import { isCalm } from '../../animations/useMotion';

/** The window, and everything in it below this element. */
function movable(from: HTMLElement): HTMLElement[] {
  const panel = from.closest<HTMLElement>('.lobby-panel');
  if (!panel) return [];
  const list = [panel];
  for (let el: HTMLElement = from; el !== panel; el = el.parentElement!) {
    for (let next = el.nextElementSibling; next; next = next.nextElementSibling) list.push(next as HTMLElement);
  }
  return list;
}

/** What is inside gets taller or shorter: the window and all below it slide to their new place instead of jumping. */
export function usePanelGlide() {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef({ screen: 0, tops: new Map<HTMLElement, number>() });
  useLayoutEffect(() => {
    const list = movable(ref.current!);
    const [panel] = list;
    if (!panel) return;
    const tops = new Map(list.map((el) => [el, el.offsetTop - (el === panel || el.offsetParent === panel ? 0 : panel.offsetTop)]));
    const { screen, tops: before } = last.current;
    last.current = { screen: window.innerHeight, tops };
    // The phone's keyboard moved it, not we
    if (screen !== window.innerHeight || isCalm()) return;
    for (const [el, top] of tops) {
      const old = before.get(el);
      if (old === undefined || Math.abs(old - top) < 2) continue;
      const moving = new DOMMatrix(getComputedStyle(el).transform).m42; // still on its way from the last time
      el.animate([{ transform: `translateY(${old + moving - top}px)` }, { transform: 'none' }], {
        duration: 240,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    }
  });
  return ref;
}
