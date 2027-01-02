import React, { useState } from 'react';
import { ArrowRight, Layers, LoaderCircle, TriangleAlert } from '../Icons';
import type { Answer, Failure } from '../../online/api';
import { explain } from '../../online/text';
import { t } from '../../i18n';
import { useSettings } from '../../settings';
import { LobbyDialog } from './LobbyParts';

/** The page beside the menu's header: same two columns as the menu itself. */
export const PAGE =
  'lobby-in flex-1 w-full max-w-6xl mx-auto p-3 sm:px-5 lg:p-8 flex flex-col gap-3 sm:grid sm:grid-cols-[minmax(270px,2fr)_3fr] sm:gap-5 lg:gap-8 sm:max-h-[780px] sm:my-auto';
/** A column that scrolls inside itself when there are two. */
export const COLUMN = 'lobby-panel flex flex-col sm:h-0 sm:min-h-full';
export const LABEL = 'text-sm font-bold text-[#d9c7a4]';

export const PageTitle: React.FC<{ title: string; onBack: () => void; children?: React.ReactNode }> = ({
  title,
  onBack,
  children,
}) => (
  <div className="ps-1.5 pe-3 py-1.5 min-h-14 flex items-center gap-1 shrink-0 border-b-2 border-[var(--line)] bg-[var(--night-600)]">
    <button
      type="button"
      data-testid="page-back"
      onClick={onBack}
      aria-label={t('رجوع')}
      className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
    >
      <ArrowRight className="w-5 h-5 ltr:rotate-180" />
    </button>
    <h2 className="flex-1 min-w-0 text-lg font-bold truncate">{title}</h2>
    {children}
  </div>
);

export const Spinner: React.FC = () => (
  <LoaderCircle className="w-5 h-5 animate-spin motion-reduce:animate-none shrink-0" />
);

export const Loading: React.FC = () => (
  <div role="status" className="lobby-wait flex-1 min-h-40 flex items-center justify-center gap-2 text-sm font-semibold text-[#d9c7a4]">
    <Spinner />
    {t('جاري التحميل...')}
  </div>
);

/** Over the words of an empty list: the fire of the camp, or one sign on a round piece. Both are as high. */
const Sign: React.FC<{ out?: boolean }> = ({ out }) => {
  const Icon = out ? TriangleAlert : Layers;
  return useSettings().look === 'clean' ? (
    <span className={`list-sign ${out ? '' : 'my-1'}`} aria-hidden="true"><Icon className="w-8 h-8" /></span>
  ) : (
    <img src={`assets/look/fire-${out ? 'out' : 'on'}.webp`} alt="" draggable={false} className={`h-20 ${out ? '-my-2' : '-my-1'}`} />
  );
};

export const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 min-h-40 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm lg:text-base font-semibold text-[#d9c7a4]">
    <Sign />
    {children}
  </div>
);

export const Failed: React.FC<{ error: Failure; onRetry: () => void }> = ({ error, onRetry }) => (
  <div role="alert" className="flex-1 min-h-40 flex flex-col items-center justify-center gap-4 p-4 text-center text-sm lg:text-base font-semibold">
    <Sign out />
    {explain(error)}
    <button type="button" onClick={onRetry} className="btn-sand h-11 px-5 rounded-xl text-sm font-bold cursor-pointer">
      {t('حاول مرة ثانية')}
    </button>
  </div>
);

export const Problem: React.FC<{ error: Failure | null }> = ({ error }) =>
  error && (
    <div role="alert" className="flex items-start gap-2 text-sm font-bold text-[#f0c662]">
      <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />
      {explain(error)}
    </div>
  );

/** Runs one request at a time and keeps its error. Resolves to the answer when it worked. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const run = async <T,>(request: Promise<Answer<T>>): Promise<(T & { ok: true }) | null> => {
    setBusy(true);
    setError(null);
    const answer = await request;
    setBusy(false);
    if (answer.ok) return answer;
    setError(answer);
    return null;
  };
  return { busy, error, setError, run };
}

/** Asks before something that cannot be undone. */
export const ConfirmDialog: React.FC<{
  title: string;
  confirm: string;
  request: () => Promise<Answer>;
  onDone: () => void;
  onClose: () => void;
  /** What to say when the server wants a fresh sign-in first. */
  signInFirst?: string;
  /** What is asked here is lost for good: a red button. */
  danger?: boolean;
  children: React.ReactNode;
}> = ({ title, confirm, request, onDone, onClose, signInFirst, danger, children }) => {
  const { busy, error, run } = useAction();
  return (
    <LobbyDialog title={title} testId="confirm-dialog" maxWidth="max-w-sm" onClose={onClose}>
      <div className="flex flex-col gap-4 text-base font-semibold leading-relaxed">
        {children}
        {signInFirst && error?.code === 'SIGN_IN_REQUIRED' ? (
          <p role="alert" className="text-[#f0c662]">{signInFirst}</p>
        ) : (
          <Problem error={error} />
        )}
        <div className="grid grid-cols-2 gap-2.5 mb-1">
          <button type="button" onClick={onClose} className="btn-sand min-h-12 rounded-xl font-bold cursor-pointer">
            {t('رجوع')}
          </button>
          <button
            type="button"
            data-testid="confirm-yes"
            disabled={busy}
            onClick={async () => (await run(request())) && onDone()}
            className={`${danger ? 'btn-sand btn-wine' : 'btn-night'} min-h-12 px-2 rounded-xl font-bold cursor-pointer`}
          >
            {confirm}
          </button>
        </div>
      </div>
    </LobbyDialog>
  );
};

export const DAY = 86_400_000;
/** A day in the player's own time zone, as a date field writes it. */
const msToDate = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The start of that day, or its last second. */
export const dateToMs = (date: string, end = false) => new Date(`${date}T${end ? '23:59:59' : '00:00:00'}`).getTime();

export const DateField: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (date: string) => void;
}> = ({ label, value, min, max, onChange }) => (
  <label className="flex flex-col gap-1.5 min-w-0">
    <span className={LABEL}>{label}</span>
    <input
      type="date"
      required
      value={msToDate(value)}
      min={min === undefined ? undefined : msToDate(min)}
      max={max === undefined ? undefined : msToDate(max)}
      onChange={(e) => e.target.value && onChange(e.target.value)}
      className="lobby-field h-12 min-w-0 rounded-xl px-3 text-base font-bold"
    />
  </label>
);
