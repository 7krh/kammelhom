import React, { useLayoutEffect, useRef } from 'react';
import type { MatchSettings } from '@kammelhom/engine';
import { TriangleAlert, X } from 'lucide-react';
import { dir, t } from '../../i18n';

export const Avatar: React.FC<{ name: string; url?: string; className?: string }> = ({
  name,
  url,
  className = 'w-11 h-11 text-lg',
}) => (
  <span
    className={`rounded-full border-2 border-[var(--line)] bg-[#e3ac36] text-[#2c1e04] font-bold overflow-hidden shrink-0 flex items-center justify-center ${className}`}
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

export const Options: React.FC<{ label: string; className: string; children: React.ReactNode }> = ({
  label,
  className,
  children,
}) => (
  <div role="group" aria-label={label}>
    <div className="text-sm font-bold text-[#d9c7a4] mb-1.5">{label}</div>
    <div className={`grid gap-2 ${className}`}>{children}</div>
  </div>
);

export type TableRules = Pick<MatchSettings, 'ruleMode' | 'turnTimeoutSec'>;

const RULE_MODES = [
  ['qayd', 'حر'],
  ['guided', 'محدود'],
] as const;
const TURN_TIMES = [
  [10, '10ث'],
  [15, '15ث'],
  [30, '30ث'],
  [0, 'مفتوح'],
] as const;

/** The two things a host chooses for a table. */
export const RuleOptions: React.FC<{ rules: TableRules; onChange: (change: Partial<TableRules>) => void }> = ({
  rules,
  onChange,
}) => (
  <div className="grid gap-4 short:grid-cols-2">
    <Options label={t('نوع اللعب')} className="grid-cols-2">
      {RULE_MODES.map(([mode, label]) => (
        <Choice
          key={mode}
          data-testid={`create-mode-${mode}`}
          selected={rules.ruleMode === mode}
          onClick={() => onChange({ ruleMode: mode })}
        >
          {t(label)}
        </Choice>
      ))}
    </Options>
    <Options label={t('وقت الدور')} className="grid-cols-4">
      {TURN_TIMES.map(([sec, label]) => (
        <Choice
          key={sec}
          data-testid={`create-timer-${sec}`}
          selected={rules.turnTimeoutSec === sec}
          onClick={() => onChange({ turnTimeoutSec: sec })}
        >
          {t(label)}
        </Choice>
      ))}
    </Options>
  </div>
);

export const DialogError: React.FC<{ text: string }> = ({ text }) => (
  <div role="alert" className="flex items-center gap-2 text-sm font-bold text-[#f0c662]">
    <TriangleAlert className="w-4 h-4 shrink-0" />
    {t(text)}
  </div>
);

export const DiscordMark: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="currentColor" aria-hidden="true">
    <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.028C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

/** Mail to it reaches the team. */
export const SUPPORT_MAIL = 'support@kammelhom.app';

/** The team answered, and the player has not read it. */
export const NewDot: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span data-testid="support-dot" className={`w-3 h-3 rounded-full bg-[#e3ac36] border-2 border-[var(--line)] shrink-0 ${className}`}>
    <span className="sr-only">{t('وصلك رد')}</span>
  </span>
);

/** The pages beside the game. Not inside Discord, where a link cannot open a new tab. */
export const SiteLinks: React.FC<{ className: string }> = ({ className }) => (
  <nav className={`flex items-center justify-center gap-2 text-sm font-semibold ${className}`}>
    {(
      [
        ['baloot.html', 'baloot-en.html', 'طريقة البلوت'],
        ['privacy.html', 'privacy.html#en', 'الخصوصية'],
        ['terms.html', 'terms.html#en', 'الشروط'],
      ] as const
    ).map(([page, english, label]) => (
      <a
        key={page}
        href={dir() === 'rtl' ? page : english}
        target="_blank"
        rel="noopener"
        className="min-h-11 px-3 flex items-center underline underline-offset-4 cursor-pointer"
      >
        {t(label)}
      </a>
    ))}
  </nav>
);

/** The rug with its four places: one lights up for everyone who is in. */
export const Places: React.FC<{ accepted: number; className: string }> = ({ accepted, className }) => (
  <svg viewBox="0 0 120 120" className={`shrink-0 ${className}`} aria-hidden="true" fill="none" strokeWidth="2.5">
    {[
      [60, 108],
      [108, 60],
      [60, 12],
      [12, 60],
    ].map(([cx, cy], i) => (
      <circle
        key={i}
        cx={cx}
        cy={cy}
        r="10"
        fill={i < accepted ? '#e3ac36' : 'none'}
        stroke={i < accepted ? '#f8ebcf' : '#a08a66'}
        strokeDasharray={i < accepted ? undefined : '4 4'}
        className={i < accepted ? 'place-in' : undefined}
      />
    ))}
    <rect x="30" y="30" width="60" height="60" rx="8" fill="#f8ebcf" stroke="#140d08" />
    <path d="M60 38 82 60 60 82 38 60z" fill="#2a211a" />
    <path d="M60 48 72 60 60 72 48 60z" fill="#e3ac36" />
  </svg>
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

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The window is gone at once, and a picture of it fades out on top. Works for every way of closing it. */
function fadeOut(dialog: HTMLDialogElement) {
  if (calm() || !('popover' in dialog)) return;
  const home = dialog.parentElement!;
  const picture = dialog.cloneNode(true) as HTMLDialogElement;
  const panel = picture.firstElementChild as HTMLElement;
  // It leaves from where it is, also when it was still coming in
  const { opacity } = getComputedStyle(dialog);
  const { transform } = getComputedStyle(dialog.firstElementChild!);
  const scrolled = dialog.querySelector('.lobby-scroll')?.scrollTop ?? 0;
  // After React is done: in development it closes and opens every window once
  queueMicrotask(() => {
    if (dialog.isConnected) return;
    picture.removeAttribute('open');
    picture.popover = 'manual';
    picture.inert = true;
    picture.style.cssText = panel.style.cssText = 'animation: none; pointer-events: none';
    for (const el of [picture, ...picture.querySelectorAll('[id], [data-testid]')]) {
      el.removeAttribute('id');
      el.removeAttribute('data-testid');
    }
    (home.isConnected ? home : document.getElementById('root')!).append(picture);
    picture.showPopover();
    picture.querySelector('.lobby-scroll')!.scrollTop = scrolled;
    const how = { duration: 150, easing: 'ease-out', fill: 'forwards' } as const;
    panel.animate([{ transform }, { transform: 'translateY(10px) scale(0.97)' }], how);
    picture.animate([{ opacity }, { opacity: 0 }], how).finished.finally(() => picture.remove());
  });
}

/** Rows and tiles that change place slide there instead of jumping. */
export function useGlide<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const places = useRef(new Map<Element, [left: number, top: number]>());
  useLayoutEffect(() => {
    const now: typeof places.current = new Map();
    for (const row of (ref.current?.children ?? []) as Iterable<HTMLElement>) {
      const before = places.current.get(row);
      const { offsetLeft: left, offsetTop: top } = row;
      now.set(row, [left, top]);
      if (!before || (before[0] === left && before[1] === top) || calm()) continue;
      row.animate([{ transform: `translate(${before[0] - left}px, ${before[1] - top}px)` }, { transform: 'none' }], {
        duration: 220,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    }
    places.current = now;
  });
  return ref;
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
    (dialog.querySelector<HTMLElement>(':is(input, textarea):not([data-quiet])') ?? dialog).focus();
    return () => {
      fadeOut(dialog);
      dialog.close();
    };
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
      className="animate-fade-in fixed inset-0 w-screen h-dvh max-w-none max-h-none bg-black/65 outline-none flex items-center justify-center p-3 sm:p-4"
    >
      <div
        data-testid={testId}
        className={`lobby-panel animate-modal-in w-full max-h-full flex flex-col ${maxWidth}`}
      >
        <div className="flex items-center justify-between gap-3 ps-5 pe-2.5 py-1.5 min-h-14 shrink-0 border-b-2 border-[var(--line)] bg-[var(--night-600)]">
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
        <div className="lobby-scroll min-h-0 p-4 sm:p-5">{children}</div>
      </div>
    </dialog>
  );
};
