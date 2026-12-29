import { isCalm } from '../animations/useMotion';
import { t } from '../i18n';
import { settings } from '../settings';
import { soundEngine, type PressSound } from './sounds';

/**
 * Which sound a button makes. `data-sound` on the button, or on anything around it, decides:
 *   tap    any button            main   the one big action
 *   switch a choice or a toggle  open   opens a window or a page
 *   close  closes or goes back   none   silent (it has a sound of its own)
 * Without it, the button's role, class and icon decide.
 */
const KINDS: readonly string[] = ['tap', 'main', 'switch', 'open', 'close'] satisfies PressSound[];

// Cards and the table have their own sounds.
const OWN_SOUND = '[data-testid="player-hand"] *, [data-testid="tap-to-take-area"], :has(.card-flip-inner), :has(img[src*="/cards/"])';
// A bid is only a choice while it waits for its turn, so it sounds like any button.
const SWITCH = ':is([role="switch"], [role="tab"], [role="radio"], [aria-pressed], [aria-selected]):not([data-testid="bidding-controls"] *)';
const testIds = (...ids: string[]) => ids.map((id) => `[data-testid="${id}"]`).join(', ');
const CLOSE = `:has(.icon-x), [aria-expanded="true"], ${testIds(
  'page-back', 'btn-leave-room', 'btn-sawa-cancel', 'qayd-close-btn',
  'quick-leave', 'queue-leave', 'ranked-cancel', 'match-over-leave', 'my-games-back',
)}`;
const OPEN = `[aria-haspopup], [aria-expanded="false"], .online-row.lobby-switch, ${testIds(
  'lobby-me', 'lobby-signin', 'lobby-settings-btn',
  'lobby-ranked', 'lobby-leagues', 'tab-create', 'change-password-open', 'change-email-open', 'league-new', 'league-manage',
  'account-games', 'my-game', 'support-new', 'room-settings', 'room-change-rules', 'phone-chat-btn', 'topbar-score-btn', 'table-support', 'table-report-player',
)}`;

export function pressSoundOf(btn: Element): PressSound | null {
  const asked = btn.closest('[data-sound]')?.getAttribute('data-sound');
  if (asked === 'none') return null;
  if (asked && KINDS.includes(asked)) return asked as PressSound;
  if (btn.matches(OWN_SOUND)) return null;
  if (btn.matches(SWITCH)) return 'switch';
  const label = btn.getAttribute('aria-label') ?? btn.textContent?.trim();
  if (btn.matches(CLOSE) || label === t('إغلاق') || label === t('رجوع')) return 'close';
  if (btn.matches(OPEN)) return 'open';
  return btn.matches('.btn-gold, .btn-go') ? 'main' : 'tap';
}

/** The quickest tap is held down this long, so it is seen: the way down and a moment on the ground. */
const HOLD_MS = 90;

/** Pushes a button down where the finger is (styles/press.css). Gives back what lets it go. */
function pushDown(btn: HTMLElement, e: PointerEvent): () => void {
  const box = btn.getBoundingClientRect();
  // In the button's own pixels: the table is drawn smaller or larger than it is.
  const x = ((e.clientX - box.left) / box.width) * btn.offsetWidth;
  const y = ((e.clientY - box.top) / box.height) * btn.offsetHeight;
  btn.style.setProperty('--finger', `calc(${x.toFixed(1)}px - var(--dent) / 2) calc(${y.toFixed(1)}px - var(--dent) / 2)`);
  btn.dataset.press = isCalm() ? 'calm' : '';
  const since = performance.now();
  return () => {
    window.setTimeout(() => delete btn.dataset.press, HOLD_MS - (performance.now() - since));
  };
}

/** After the page was scrolled, this long a touch may be the next push of the same scroll. */
const SCROLL_REST_MS = 1200;

/**
 * Every button answers on the PRESS (not the release) with a click and, on phones that
 * support it, a short tap of vibration, and goes down under the finger at the same moment.
 */
export function installPressFeedback(): void {
  soundEngine.prefetch();
  // Phones only allow sound from the end of a touch, and pause it after a call or a locked screen.
  for (const type of ['pointerdown', 'pointerup', 'keydown']) {
    window.addEventListener(type, () => soundEngine.unlock());
  }

  let scrolledAt = -Infinity;
  let waiting: { id: number; answer: () => void } | null = null;
  let letGo: (() => void) | null = null;
  const release = () => {
    letGo?.();
    letGo = null;
  };

  window.addEventListener('pointerdown', (e) => {
    waiting = null;
    const btn = (e.target as Element | null)?.closest?.('button');
    if (!btn || e.button !== 0 || btn.matches(':disabled, [aria-disabled="true"]')) return;
    const touch = e.pointerType === 'touch';
    const scrolling = touch && performance.now() - scrolledAt < SCROLL_REST_MS;
    release();
    if (!scrolling) letGo = pushDown(btn, e);
    const sound = pressSoundOf(btn);
    if (!sound && !scrolling) return;
    const answer = () => {
      if (scrolling) letGo = pushDown(btn, e);
      if (!sound) return;
      soundEngine.playPress(sound);
      if (touch && settings().vibration) navigator.vibrate?.(10);
    };
    // Two presses answer on the release instead: the first on an iPhone, where sound is still locked,
    // and one that may only be pushing a list along.
    if (scrolling || (touch && !soundEngine.ready)) {
      waiting = { id: e.pointerId, answer };
    } else answer();
  });
  window.addEventListener('pointerup', (e) => {
    if (waiting?.id === e.pointerId) waiting.answer();
    waiting = null;
    release();
  });
  // The browser took the touch over to scroll.
  window.addEventListener('pointercancel', () => {
    waiting = null;
    release();
    scrolledAt = performance.now();
  });
  window.addEventListener('scroll', () => {
    if (scrolledAt > -Infinity && performance.now() - scrolledAt < SCROLL_REST_MS) scrolledAt = performance.now();
  }, { capture: true, passive: true });
}
