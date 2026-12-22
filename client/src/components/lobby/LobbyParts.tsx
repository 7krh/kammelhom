import React, { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { dir, t } from '../../i18n';

export const Avatar: React.FC<{ name: string; url?: string; className?: string }> = ({
  name,
  url,
  className = 'w-11 h-11 text-lg',
}) => (
  <span
    className={`rounded-full border-2 border-[#f8ebcf] bg-[linear-gradient(#f0c662,#c98f22)] text-[#2c1e04] font-bold overflow-hidden shrink-0 flex items-center justify-center ${className}`}
  >
    {url ? <img src={url} alt="" className="w-full h-full object-cover" /> : name.slice(0, 1)}
  </span>
);

/** One option out of a few: cream when chosen. */
export const Choice: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { selected: boolean }
> = ({ selected, className = '', ...rest }) => (
  <button
    type="button"
    aria-pressed={selected}
    className={`lobby-choice min-h-11 px-2 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer ${className}`}
    {...rest}
  />
);

interface LobbyDialogProps {
  title: React.ReactNode;
  testId: string;
  backdropTestId?: string;
  maxWidth: string;
  /** Without it the window waits for an answer: no close button, and Escape does nothing. */
  onClose?: () => void;
  children: React.ReactNode;
}

/** A native dialog, so the browser handles Escape, keeps Tab inside and returns the focus after. */
export const LobbyDialog: React.FC<LobbyDialogProps> = ({
  title,
  testId,
  backdropTestId,
  maxWidth,
  onClose,
  children,
}) => {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // `data-quiet`: a phone would open its keyboard over the window
    (dialog.querySelector<HTMLElement>('input:not([data-quiet]), textarea') ?? dialog).focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      dir={dir()}
      tabIndex={-1}
      aria-labelledby={`${testId}-title`}
      data-testid={backdropTestId}
      onCancel={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) onClose?.();
      }}
      // The browser may close every open window with one Escape; only the top one should go
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose?.()}
      className="animate-fade-in fixed inset-0 w-screen h-dvh max-w-none max-h-none bg-black/60 outline-none flex items-center justify-center p-3 sm:p-4"
    >
      <div
        data-testid={testId}
        className={`lobby-panel animate-modal-in w-full max-h-full flex flex-col ${maxWidth}`}
      >
        <div className="flex items-center justify-between gap-3 ps-5 pe-2.5 py-2 min-h-15 shrink-0">
          <h2 id={`${testId}-title`} className="text-lg font-bold flex items-center gap-2 min-w-0">
            {title}
          </h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
              aria-label={t('إغلاق')}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        <div className="lobby-weave" />
        <div className="overflow-y-auto min-h-0 p-4 sm:p-5">{children}</div>
      </div>
    </dialog>
  );
};
