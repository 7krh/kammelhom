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
const CLOSE = `:has(.lucide-x), [aria-expanded="true"], ${testIds('page-back', 'btn-leave-room', 'btn-sawa-cancel', 'qayd-close-btn')}`;
const OPEN = `[aria-haspopup], [aria-expanded="false"], ${testIds(
  'lobby-me', 'lobby-signin', 'lobby-howto', 'lobby-howto-phone', 'lobby-report', 'lobby-report-phone', 'lobby-settings-btn',
  'lobby-ranked', 'lobby-leagues', 'tab-create', 'settings-report', 'change-password-open', 'change-email-open', 'league-new', 'league-manage',
  'room-report', 'room-change-rules', 'phone-chat-btn', 'topbar-score-btn', 'topbar-report', 'table-report', 'table-report-player',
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

/** After the page was scrolled, this long a touch may be the next push of the same scroll. */
const SCROLL_REST_MS = 1200;

/**
 * Every button answers on the PRESS (not the release) with a click and, on phones that
 * support it, a short tap of vibration. The visual sink itself is pure CSS (`:active`).
 */
export function installPressFeedback(): void {
  soundEngine.prefetch();
  // Phones only allow sound from the end of a touch, and pause it after a call or a locked screen.
  for (const type of ['pointerdown', 'pointerup', 'keydown']) {
    window.addEventListener(type, () => soundEngine.unlock());
  }

  let scrolledAt = -Infinity;
  let waiting: { id: number; answer: () => void } | null = null;

  window.addEventListener('pointerdown', (e) => {
    waiting = null;
    const btn = (e.target as Element | null)?.closest?.('button');
    if (!btn || e.button !== 0 || btn.matches(':disabled, [aria-disabled="true"]')) return;
    const sound = pressSoundOf(btn);
    if (!sound) return;
    const touch = e.pointerType === 'touch';
    const answer = () => {
      soundEngine.playPress(sound);
      if (touch && settings().vibration) navigator.vibrate?.(10);
    };
    // Two presses answer on the release instead: the first on an iPhone, where sound is still locked,
    // and one that may only be pushing a list along.
    if (touch && (!soundEngine.ready || performance.now() - scrolledAt < SCROLL_REST_MS)) {
      waiting = { id: e.pointerId, answer };
    } else answer();
  });
  window.addEventListener('pointerup', (e) => {
    if (waiting?.id === e.pointerId) waiting.answer();
    waiting = null;
  });
  // The browser took the touch over to scroll.
  window.addEventListener('pointercancel', () => {
    waiting = null;
    scrolledAt = performance.now();
  });
  window.addEventListener('scroll', () => {
    if (scrolledAt > -Infinity && performance.now() - scrolledAt < SCROLL_REST_MS) scrolledAt = performance.now();
  }, { capture: true, passive: true });
}
