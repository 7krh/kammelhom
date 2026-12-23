import React from 'react';

export const HEADING = 'text-sm font-bold text-[#d9c7a4]';

export const Hint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="block text-sm font-semibold leading-snug text-[#d9c7a4]">{children}</span>
);

export const Switch: React.FC<{
  testId: string;
  label: string;
  /** Only where the name does not say it all. */
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}> = ({ testId, label, hint, on, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    data-testid={testId}
    onClick={() => onChange(!on)}
    className="lobby-switch w-full min-h-13 py-2 flex items-center justify-between gap-4 rounded-lg text-base font-bold text-start cursor-pointer border-b border-[var(--night-400)] last:border-0"
  >
    <span>
      {label}
      {hint && <Hint>{hint}</Hint>}
    </span>
    <span
      className={`w-13 h-8 p-[3px] shrink-0 rounded-full border-2 border-[var(--line)] transition-colors ${on ? 'bg-[#e3ac36]' : 'bg-[var(--night-900)]'}`}
    >
      <span className={`block w-[22px] h-[22px] rounded-full transition-[translate,background-color] duration-200 ease-out ${on ? 'bg-[#f8ebcf] translate-x-5 rtl:-translate-x-5' : 'bg-[#a8977d]'}`} />
    </span>
  </button>
);
