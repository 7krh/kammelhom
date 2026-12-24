import React, { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, ChevronLeft, LogIn, RefreshCw, TriangleAlert } from 'lucide-react';
import { staffCan, type AdminMe, type AdminPerson, type MatchKind, type StaffAction, type StaffRole } from '@kammelhom/engine';
import type { Answer, Failure } from '../online/api';
import { explain, playerName } from '../online/text';
import { t } from '../i18n';
import { Avatar, Choice, LobbyDialog, Options } from '../components/lobby/LobbyParts';
import { Spinner, useAction } from '../components/lobby/OnlineParts';
import { href, startSignIn } from './route';

export { Avatar, Choice } from '../components/lobby/LobbyParts';
export { DAY, DateField, Empty, LABEL, Spinner, dateToMs, useAction } from '../components/lobby/OnlineParts';

/** Small text beside or under the main one. */
export const QUIET = 'text-sm font-semibold text-[#d9c7a4]';

export const ROLE_NAMES: Record<StaffRole, string> = {
  owner: 'المالك',
  admin: 'مدير',
  moderator: 'مشرف',
  tester: 'مجرّب',
};
export const KIND_NAMES: Record<MatchKind, string> = {
  quick: 'لعب سريع',
  ranked: 'تنافسي',
  league: 'دوري',
  friends: 'جلسة مفتوحة',
  bots: 'ضد الكمبيوتر',
};

// --- Who is here ---

/** Somebody whose role is in force. */
export type Staff = AdminMe & { role: StaffRole };
export const StaffContext = createContext<Staff | null>(null);

export function useStaff(): Staff & { can: (action: StaffAction) => boolean } {
  const me = useContext(StaffContext)!;
  return { ...me, can: (action) => staffCan(me.role, action) };
}

// --- Building blocks ---

type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  /** `main`: cream, one in each place. `plain`: dark. `quiet`: no frame. */
  kind?: 'main' | 'plain' | 'quiet';
  type?: 'button' | 'submit';
  busy?: boolean;
  icon?: React.ReactNode;
  /** Makes it a link that looks the same. */
  href?: string;
  /** With `href`: just before it opens. */
  onOpen?: () => void;
};
const FACES = { main: 'btn-sand', plain: 'btn-night', quiet: 'lobby-quiet' };

export const Button: React.FC<ButtonProps> = ({
  kind = 'plain', type = 'button', busy, icon, href: to, onOpen, className = '', disabled, children, ...rest
}) => {
  const look = `${FACES[kind]} min-h-11 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer ${className}`;
  const inside = <>{busy ? <Spinner /> : icon}{children}</>;
  if (to !== undefined) return <a href={to} onClick={onOpen} aria-label={rest['aria-label']} className={look}>{inside}</a>;
  return (
    <button {...rest} type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={look}>
      {inside}
    </button>
  );
};

/** A whole section. `back` is the address of the list it came from. */
export const Page: React.FC<{
  title: string;
  action?: React.ReactNode;
  back?: string;
  onRefresh?: () => void | Promise<void>;
  children: React.ReactNode;
}> = ({ title, action, back, onRefresh, children }) => {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = `${title} | ${t('لوحة الإدارة')}`;
  }, [title]);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 min-h-12">
        {back && (
          <a href={back} aria-label={t('رجوع')} className="adm-on-sand w-11 h-11 rounded-xl flex items-center justify-center shrink-0">
            <ArrowRight className="w-5 h-5 ltr:rotate-180" />
          </a>
        )}
        <h1 className="flex-1 min-w-0 text-xl lg:text-2xl font-bold truncate text-[var(--night-700)]">{title}</h1>
        {action}
        {onRefresh && (
          <button
            type="button"
            disabled={busy}
            aria-label={t('حدّث')}
            title={t('حدّث')}
            onClick={async () => {
              setBusy(true);
              await onRefresh();
              setBusy(false);
            }}
            className="adm-on-sand w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-5 h-5 ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
};

export const Card: React.FC<{ title?: string; action?: React.ReactNode; className?: string; testId?: string; children: React.ReactNode }> = ({
  title, action, className = '', testId, children,
}) => (
  <section data-testid={testId} className={`adm-card p-3.5 sm:p-4 flex flex-col gap-3 min-w-0 ${className}`}>
    {(title || action) && (
      <div className="flex items-center justify-between gap-3">
        {title && <h2 className="text-base font-bold">{title}</h2>}
        {action}
      </div>
    )}
    {children}
  </section>
);

/** A line in a list. With `href` or `onClick` all of it can be pressed. */
export const Row: React.FC<{ href?: string; onClick?: () => void; className?: string; testId?: string; children: React.ReactNode }> = ({
  href: to, onClick, className = '', testId, children,
}) => {
  const look = `online-row rounded-xl px-3.5 py-2.5 flex items-center gap-3 text-start min-w-0 ${className}`;
  const arrow = <ChevronLeft className="w-5 h-5 shrink-0 ltr:rotate-180" aria-hidden="true" />;
  if (to !== undefined) return <a href={to} data-testid={testId} className={`adm-press ${look}`}>{children}{arrow}</a>;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} data-testid={testId} className={`adm-press w-full cursor-pointer ${look}`}>
        {children}
        {arrow}
      </button>
    );
  }
  return <div data-testid={testId} className={look}>{children}</div>;
};

export const Tile: React.FC<{ label: string; value: React.ReactNode; note?: React.ReactNode; href?: string; onOpen?: () => void }> = ({
  label, value, note, href: to, onOpen,
}) => {
  const inside = (
    <>
      <span className="text-sm font-bold text-[#d9c7a4]">{label}</span>
      <span className="text-2xl lg:text-3xl font-bold tabular-nums">{value}</span>
      {note && <span className="text-sm font-semibold text-[#d9c7a4]">{note}</span>}
    </>
  );
  const look = 'adm-card px-4 py-3 flex flex-col gap-0.5 leading-snug min-w-0';
  return to === undefined ? <div className={look}>{inside}</div> : <a href={to} onClick={onOpen} className={`adm-press ${look}`}>{inside}</a>;
};

type FieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  label: string;
  hint?: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  /** More than one line to write in. */
  lines?: number;
};
export const Field: React.FC<FieldProps> = ({ label, hint, value, onChange, lines, className = '', ...rest }) => {
  const id = useId();
  const look = 'lobby-field select-text w-full min-w-0 rounded-xl px-3.5 text-base font-semibold';
  const shared = { id, value, dir: rest.dir ?? 'auto', 'aria-describedby': hint ? `${id}-hint` : undefined };
  return (
    <div className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <label htmlFor={id} className="text-sm font-bold text-[#d9c7a4]">{label}</label>
      {lines ? (
        <textarea
          {...shared}
          rows={lines}
          maxLength={rest.maxLength}
          placeholder={rest.placeholder}
          disabled={rest.disabled}
          required={rest.required}
          onChange={(e) => onChange(e.target.value)}
          className={`${look} py-2.5`}
        />
      ) : (
        <input {...rest} {...shared} onChange={(e) => onChange(e.target.value)} className={`${look} h-12`} />
      )}
      {hint && <span id={`${id}-hint`} className={QUIET}>{hint}</span>}
    </div>
  );
};

/** One out of a few, side by side. The names are already translated. */
export function Choices<T extends string | number>({ label, options, value, onChange, disabled, className }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Tailwind columns, when all in one line is too tight. */
  className?: string;
}) {
  return (
    <Options label={label} className={className ?? 'grid-flow-col auto-cols-fr'}>
      {options.map(([id, name]) => (
        <Choice key={id} selected={id === value} disabled={disabled} onClick={() => onChange(id)}>
          {name}
        </Choice>
      ))}
    </Options>
  );
}

export const RoleMark: React.FC<{ role: StaffRole }> = ({ role }) => (
  <span className="adm-mark" data-role={role}>{t(ROLE_NAMES[role])}</span>
);

/** Picture and name. Opens the player for those who may. */
export const Person: React.FC<{ person: AdminPerson; small?: boolean; children?: React.ReactNode }> = ({ person, small, children }) => {
  const { can } = useStaff();
  const name = playerName(person.name);
  const text = <bdi className="block font-bold truncate">{name}</bdi>;
  return (
    <span className={`flex items-center min-w-0 ${small ? 'gap-2 text-sm' : 'gap-3 text-base'}`}>
      <Avatar name={name} url={person.avatarUrl} className={small ? 'w-7 h-7 text-sm' : undefined} />
      <span className="min-w-0 leading-snug">
        {can('players') && person.name ? <a href={href('players', person.id)} className="adm-link block min-w-0">{text}</a> : text}
        {children}
      </span>
    </span>
  );
};

/** The next page of a list from `usePages`. */
export const More: React.FC<{ next?: string | number | null; loading: boolean; load: (after: string | number) => unknown }> = ({ next, loading, load }) =>
  next ? <Button busy={loading} onClick={() => void load(next)}>{t('المزيد')}</Button> : null;

// --- Waiting and problems ---

export const Loading: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div role="status" className="lobby-wait flex flex-col gap-3">
    <span className="sr-only">{t('جاري التحميل...')}</span>
    {Array.from({ length: rows }, (_, i) => <div key={i} className="adm-skeleton h-16 rounded-2xl" />)}
  </div>
);

const needsSignIn = (error: Failure) => error.code === 'FRESH_SIGN_IN' || error.code === 'SIGN_IN_REQUIRED';

const SignInAgain: React.FC = () => {
  const me = useContext(StaffContext);
  const way = me?.site === 'dev' ? 'door' : me?.login?.startsWith('google') ? 'google' : 'discord';
  return (
    <Button kind="main" icon={<LogIn className="w-4 h-4" />} onClick={() => startSignIn(way)}>
      {t('سجّل دخولك مرة ثانية')}
    </Button>
  );
};

/** Explains what went wrong. An old sign-in can be renewed right there. */
export const Problem: React.FC<{ error?: Failure | null }> = ({ error }) =>
  error ? (
    <div role="alert" className="flex flex-col items-start gap-3 text-sm font-bold text-[#f0c662]">
      <span className="flex items-start gap-2">
        <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />
        {explain(error)}
      </span>
      {needsSignIn(error) && <SignInAgain />}
    </div>
  ) : null;

/** Instead of a section that did not load. */
export const Failed: React.FC<{ error: Failure; onRetry: () => void }> = ({ error, onRetry }) => (
  <div role="alert" className="adm-card min-h-40 flex flex-col items-center justify-center gap-4 p-5 text-center text-base font-semibold">
    {explain(error)}
    {needsSignIn(error) ? <SignInAgain /> : <Button kind="main" onClick={onRetry}>{t('حاول مرة ثانية')}</Button>}
  </div>
);

/** Asks first. `children` says in plain words what will happen, `verb` is what the button does. */
export function ConfirmBox<T = object>({ title, verb, request, onDone, onClose, disabled, children }: {
  title: string;
  verb: string;
  request: () => Promise<Answer<T>>;
  /** The box does not close by itself: close it here. */
  onDone: (answer: T) => void;
  onClose: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const { busy, error, run } = useAction();
  return (
    <LobbyDialog title={title} testId="confirm-box" maxWidth="max-w-md" onClose={onClose}>
      <div className="flex flex-col gap-4 text-base font-semibold leading-relaxed">
        {children}
        <Problem error={error} />
        <div className="grid grid-cols-2 gap-2.5 mb-1">
          <Button onClick={onClose}>{t('رجوع')}</Button>
          <Button
            kind="main"
            data-testid="confirm-yes"
            busy={busy}
            disabled={disabled}
            onClick={async () => {
              const answer = await run(request());
              if (answer) onDone(answer);
            }}
          >
            {verb}
          </Button>
        </div>
      </div>
    </LobbyDialog>
  );
}

// --- The line at the bottom ---

const NOTE_MS = 10_000;
interface Note { id: number; text: string; onUndo?: () => unknown }
let note: Note | null = null;
let notes = 0;
const noteListeners = new Set<() => void>();
function setNote(next: Note | null): void {
  note = next;
  noteListeners.forEach((l) => l());
}

/** Says that it is done, with a button that takes it back for 10 seconds. */
export const showUndo = (text: string, onUndo: () => unknown) => setNote({ id: ++notes, text, onUndo });
export const showDone = (text: string) => setNote({ id: ++notes, text });

/** Once on the page, in AdminApp. */
export const Toast: React.FC = () => {
  const shown = useSyncExternalStore(
    (l) => {
      noteListeners.add(l);
      return () => noteListeners.delete(l);
    },
    () => note
  );
  useEffect(() => {
    if (!shown) return;
    const id = window.setTimeout(() => note === shown && setNote(null), shown.onUndo ? NOTE_MS : NOTE_MS / 2);
    return () => window.clearTimeout(id);
  }, [shown]);
  return (
    <div role="status" className="adm-toast">
      {shown && (
        <div key={shown.id} className="adm-card lobby-in ps-4 pe-2 py-2 min-h-14 flex items-center gap-3 text-sm font-bold">
          <span className="flex-1 min-w-0">{shown.text}</span>
          {shown.onUndo && (
            <Button
              kind="main"
              onClick={() => {
                setNote(null);
                void shown.onUndo!();
              }}
            >
              {t('تراجع')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

/** Runs `what` again and again while the page is looked at, and when it is looked at again. */
export function useEvery(ms: number, what: () => unknown): void {
  const latest = useRef(what);
  latest.current = what;
  useEffect(() => {
    const run = () => void (document.visibilityState === 'visible' && latest.current());
    const id = window.setInterval(run, ms);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', run);
    };
  }, [ms]);
}
