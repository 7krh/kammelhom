import { soundEngine } from './sounds';

/**
 * Every button answers on the PRESS (not the release) with a click and, on phones that
 * support it, a short tap of vibration. The visual sink itself is pure CSS (`:active`).
 */
export function installPressFeedback(): void {
  // Phones only allow sound from the end of a touch, and pause it after a call or a locked screen.
  for (const type of ['pointerdown', 'pointerup', 'keydown']) {
    window.addEventListener(type, () => soundEngine.unlock());
  }
  window.addEventListener('pointerdown', (e) => {
    const btn = (e.target as Element | null)?.closest?.('button');
    if (!btn || btn.disabled) return;
    // Cards and the table have their own sounds.
    if (btn.matches('[data-testid="tap-to-take-area"]') || btn.querySelector('img[src*="/cards/"]')) return;
    soundEngine.playUiClick();
    if (e.pointerType === 'touch') navigator.vibrate?.(10);
  });
}
