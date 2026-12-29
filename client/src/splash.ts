import { isCalm } from './animations/useMotion';
import { dir, t } from './i18n';

/** The closed tent of index.html, which covers the page until the game is ready. */
let splash = document.getElementById('splash');

/** The game itself has arrived: only the player's session is missing. */
export function startSplash(): void {
  if (!splash) return;
  splash.dir = dir();
  if (isCalm()) splash.dataset.calm = '';
  const note = document.createElement('p');
  note.className = 'splash-note';
  note.setAttribute('role', 'status');
  note.textContent = t('جاري التحميل...');
  splash.querySelector('.splash-about')?.replaceWith(note);
}

/** Opens the tent. The page under it works from the first moment; the logo flies to its place on it. */
export function openSplash(): void {
  if (!splash) return;
  const tent = splash;
  splash = null;
  tent.style.pointerEvents = 'none';
  tent.style.background = 'none';
  tent.setAttribute('aria-hidden', 'true');
  const logo = tent.querySelector<HTMLElement>('.logo');
  const place = [...document.querySelectorAll<HTMLElement>('#root .logo')].find((el) => el.offsetWidth > 0);
  const fade = (el: Element, duration: number) => el.animate({ opacity: [getComputedStyle(el).opacity, '0'] }, { duration, fill: 'forwards' });

  const gone = ['pointerdown', 'keydown', 'wheel', 'resize'];
  const end = () => {
    gone.forEach((what) => window.removeEventListener(what, end));
    if (place) place.style.visibility = '';
    tent.remove();
  };
  const after = (moves: Animation[]) => void Promise.all(moves.map((a) => a.finished)).then(end, end);
  if (isCalm() || !logo) return after([fade(tent, 120)]);

  const moves = [...tent.querySelectorAll('.splash-sun, .splash-note, .splash-about')].map((el) => fade(el, 150));
  const flaps = [...tent.querySelectorAll<HTMLElement>('.splash-flap')];
  if (document.querySelector('[data-home]')) {
    // Pulled aside at the top, the cloth gathers at the edge and its lower end comes a little later
    const { offsetWidth, offsetHeight } = flaps[0];
    const late = Math.min(5, (Math.atan((offsetWidth * 0.2) / offsetHeight) * 180) / Math.PI);
    flaps.forEach((el, n) => {
      const side = n ? -1 : 1;
      const sway = (Math.atan(new DOMMatrix(getComputedStyle(el).transform).c) * 180) / Math.PI;
      const aside = Array.from({ length: 9 }, (_, i) => {
        const p = i / 8;
        return { transform: `translateX(${-104 * side * p}%) scaleX(${1 - p / 2}) skewX(${sway * (1 - p) + side * late * Math.sin(Math.PI * p)}deg)` };
      });
      moves.push(el.animate(aside, { duration: 420, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' }));
    });
  } else moves.push(...flaps.map((el) => fade(el, 150)));

  moves.push(logo.animate({ opacity: 0 }, { duration: 240, fill: 'forwards', pseudoElement: '::before' }));

  // The pack may still be opening: that goes on during the flight. A card that looks out goes back
  for (const card of logo.children) {
    for (const a of card.getAnimations()) {
      if (a.effect?.getTiming().iterations !== Infinity) moves.push(a);
      else {
        const { transform } = getComputedStyle(card);
        const looking = Number(a.currentTime) > Number(a.effect.getTiming().delay);
        a.cancel();
        if (looking) moves.push(card.animate({ transform: [transform, 'none'] }, 240));
      }
    }
  }
  if (place) {
    const from = logo.getBoundingClientRect();
    const to = place.getBoundingClientRect();
    // The page is still rising into its place
    const page = place.closest('.lobby-in');
    const rising = page ? new DOMMatrix(getComputedStyle(page).transform).f : 0;
    const x = to.x + to.width / 2 - from.x - from.width / 2;
    const y = to.y - rising + to.height / 2 - from.y - from.height / 2;
    place.style.visibility = 'hidden';
    moves.push(
      logo.animate([{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) scale(${to.width / from.width})` }], {
        duration: 420,
        easing: 'cubic-bezier(0.45, 0, 0.25, 1)',
        fill: 'forwards',
      })
    );
  } else moves.push(fade(logo, 150));
  gone.forEach((what) => window.addEventListener(what, end));
  after(moves);
}
