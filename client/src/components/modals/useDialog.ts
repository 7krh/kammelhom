import { useEffect, useRef } from 'react';

/** Keyboard behaviour of a window: takes the focus, keeps Tab inside, closes on Escape, gives the focus back. */
export function useDialog(open: boolean, onClose?: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const before = document.activeElement as HTMLElement | null;
    el.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current?.();
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
      const next = e.shiftKey ? items[items.length - 1] : items[0];
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      const at = document.activeElement;
      if (at === edge || at === el || !el.contains(at)) {
        e.preventDefault();
        next?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      before?.focus({ preventScroll: true });
    };
  }, [open]);

  return { ref, role: 'dialog', 'aria-modal': true, tabIndex: -1 } as const;
}
