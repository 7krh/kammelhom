import React, { useId, useRef, useState } from 'react';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { api } from '../../online/api';
import { latinDigits } from '../../online/text';
import { t } from '../../i18n';
import { Choice, LobbyDialog } from '../lobby/LobbyParts';
import { LABEL, Problem, Spinner, useAction } from '../lobby/OnlineParts';

const HINT = 'text-sm font-semibold text-[#d9c7a4] leading-relaxed';
const SUBMIT = 'btn-sand h-12 px-4 rounded-xl text-base font-bold flex items-center justify-center gap-2 cursor-pointer';
const TEXT_BUTTON = 'lobby-quiet self-start h-11 px-2 -mx-2 rounded-xl text-sm font-bold underline underline-offset-4 cursor-pointer';

interface FieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  hint?: string;
  onChange: (text: string) => void;
}

const Field: React.FC<FieldProps> = ({ label, hint, onChange, type = 'text', ...rest }) => {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="relative">
        <input
          id={id}
          data-quiet
          dir="ltr"
          required
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          type={shown ? 'text' : type}
          aria-describedby={hint && `${id}-hint`}
          onChange={(e) => onChange(e.target.value)}
          className={`lobby-field select-text w-full h-12 rounded-xl ps-3.5 ${isPassword ? 'pe-13' : 'pe-3.5'} text-base font-semibold [&::-ms-reveal]:hidden`}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            aria-label={t('أظهر كلمة المرور')}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
            className="lobby-quiet absolute right-0.5 top-0.5 w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer"
          >
            {shown ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
        )}
      </div>
      {hint && <p id={`${id}-hint`} className={HINT}>{hint}</p>}
    </div>
  );
};

/** What the server would refuse without saying why. */
function wrongWith(username: string, password: string): string | null {
  if (!/^[a-z0-9_.]{3,20}$/i.test(username)) {
    return t('اسم المستخدم من 3 إلى 20 خانة: حروف إنجليزية وأرقام و _ ونقطة');
  }
  const length = [...password].length;
  if (length < 8 || length > 128) return t('كلمة المرور من 8 إلى 128 خانة');
  return password.toLowerCase() === username.toLowerCase() ? t('لا تخلي كلمة المرور نفس اسم المستخدم') : null;
}

/** An action that explains some errors in its own words. */
function usePasswordAction(words: Partial<Record<string, string>>) {
  const action = useAction();
  const [wrong, setWrong] = useState<string | null>(null);
  const text = wrong ?? (action.error && words[action.error.code]);
  const run: typeof action.run = (request) => {
    setWrong(null);
    return action.run(request);
  };
  const clear = () => {
    setWrong(null);
    action.setError(null);
  };
  const problem = text ? <p role="alert" className="text-sm font-bold text-[#f0c662]">{text}</p> : <Problem error={action.error} />;
  return { busy: action.busy, run, setWrong, clear, problem };
}

const TOO_COMMON = 'كلمة المرور هذي سهلة التخمين، اختر غيرها';

/** Shown once. No way to close it but the button, so nobody loses the code by accident. */
const RecoveryCode: React.FC<{ code: string; onDone: () => void }> = ({ code, onDone }) => {
  const [copied, setCopied] = useState(false);
  const text = useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      window.getSelection()?.selectAllChildren(text.current!); // not allowed inside Discord
    }
  };
  return (
    <LobbyDialog title={t('احفظ رمز الاسترجاع')} testId="recovery-code" maxWidth="max-w-sm">
      <div className="flex flex-col gap-4 text-base font-semibold leading-relaxed">
        <p>{t('هذا الرمز يرجّع لك حسابك إذا نسيت كلمة المرور، وما راح نعرضه مرة ثانية.')}</p>
        <code
          ref={text}
          dir="ltr"
          data-testid="recovery-code-text"
          className="lobby-field select-all rounded-xl py-3.5 text-center text-lg sm:text-xl font-bold tracking-wide whitespace-nowrap"
        >
          {code}
        </code>
        <button type="button" data-testid="recovery-copy" onClick={() => void copy()} className={SUBMIT}>
          {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
          <span aria-live="polite">{copied ? t('انتسخ الرمز') : t('انسخ الرمز')}</span>
        </button>
        <p className="text-[#f0c662]">
          {t('بدون هذا الرمز، أو طريقة دخول ثانية مربوطة بحسابك، ما نقدر نرجّع لك الحساب.')}
        </p>
        <button
          type="button"
          data-testid="recovery-done"
          onClick={onDone}
          className="btn-night min-h-12 mb-1 px-4 rounded-xl font-bold cursor-pointer"
        >
          {t('حفظت الرمز، كمّل')}
        </button>
      </div>
    </LobbyDialog>
  );
};

type Mode = 'new' | 'in' | 'forgot';

/** A new account, signing in, or a new password with the recovery code. With `link` it adds a username to this account. */
export const PasswordSignIn: React.FC<{ link?: boolean; start?: Mode; onDone: () => void }> = ({
  link = false,
  start = 'new',
  onDone,
}) => {
  const [mode, setMode] = useState<Mode>(start);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const { busy, run, setWrong, clear, problem } = usePasswordAction({
    WRONG_CODE: t('اسم المستخدم أو رمز الاسترجاع غلط'),
    ...(mode !== 'in' && { INVALID: t(TOO_COMMON) }),
  });

  const open = (next: Mode) => {
    setMode(next);
    setPassword('');
    clear();
  };

  const submit = async () => {
    const name = username.trim();
    if (mode === 'in') {
      if (await run(api('POST', '/auth/password/login', { username: name, password }))) onDone();
      return;
    }
    const wrong = wrongWith(name, password);
    if (wrong) return setWrong(wrong);
    const answer = await run(
      mode === 'new'
        ? api<{ recoveryCode: string }>('POST', '/auth/password/register', { username: name, password, ...(link && { link }) })
        : api<{ recoveryCode: string }>('POST', '/auth/password/reset', { username: name, recoveryCode: code, password })
    );
    if (answer) setRecoveryCode(answer.recoveryCode);
  };

  return (
    <div className="flex flex-col gap-4">
      {!link && mode !== 'forgot' && (
        <div role="group" aria-label={t('ادخل أو سوّ حساب')} className="grid grid-cols-2 gap-2">
          <Choice selected={mode === 'new'} data-testid="password-new" onClick={() => open('new')}>
            {t('حساب جديد')}
          </Choice>
          <Choice selected={mode === 'in'} data-testid="password-in" onClick={() => open('in')}>
            {t('عندي حساب')}
          </Choice>
        </div>
      )}
      {mode === 'forgot' && (
        <div>
          <h3 className="text-base font-bold">{t('نسيت كلمة المرور')}</h3>
          <p className={HINT}>{t('اكتب رمز الاسترجاع اللي حفظته يوم سويت حسابك، واختر كلمة مرور جديدة.')}</p>
        </div>
      )}
      <form
        noValidate
        data-testid="password-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void submit();
        }}
        className="flex flex-col gap-3"
      >
        <Field
          label={t('اسم المستخدم')}
          name="username"
          data-testid="password-username"
          autoComplete="username"
          maxLength={20}
          value={username}
          onChange={(text) => setUsername(latinDigits(text))}
          hint={mode === 'new' ? t('للدخول فقط، وما يشوفه أحد غيرك. حروف إنجليزية وأرقام.') : undefined}
        />
        {mode === 'forgot' && (
          <Field
            label={t('رمز الاسترجاع')}
            name="recovery-code"
            data-testid="password-recovery"
            autoComplete="off"
            maxLength={40}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            value={code}
            onChange={(text) => setCode(latinDigits(text))}
          />
        )}
        <Field
          key={mode} // hides it again
          label={mode === 'forgot' ? t('كلمة المرور الجديدة') : t('كلمة المرور')}
          type="password"
          name="password"
          data-testid="password-password"
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          maxLength={256}
          value={password}
          onChange={setPassword}
          hint={mode === 'in' ? undefined : t('8 خانات أو أكثر')}
        />
        {problem}
        <button
          type="submit"
          data-testid="password-submit"
          disabled={busy || !username.trim() || !password || (mode === 'forgot' && !code.trim())}
          className={SUBMIT}
        >
          {busy && <Spinner />}
          {link ? t('أضف اسم المستخدم') : mode === 'new' ? t('سوّ حسابي') : mode === 'in' ? t('ادخل') : t('غيّر كلمة المرور وادخل')}
        </button>
      </form>
      {mode === 'in' && (
        <button type="button" data-testid="password-forgot" onClick={() => open('forgot')} className={TEXT_BUTTON}>
          {t('نسيت كلمة المرور؟')}
        </button>
      )}
      {mode === 'forgot' && (
        <button type="button" onClick={() => open('in')} className={TEXT_BUTTON}>
          {t('رجوع')}
        </button>
      )}
      {recoveryCode && <RecoveryCode code={recoveryCode} onDone={onDone} />}
    </div>
  );
};

export const ChangePassword: React.FC<{ username: string; onClose: () => void }> = ({ username, onClose }) => {
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [done, setDone] = useState(false);
  const { busy, run, setWrong, problem } = usePasswordAction({
    WRONG_PASSWORD: t('كلمة المرور الحالية غلط'),
    INVALID: t(TOO_COMMON),
  });

  const submit = async () => {
    const wrong = wrongWith(username, newPassword);
    if (wrong) return setWrong(wrong);
    if (await run(api('POST', '/auth/password/change', { password, newPassword }))) setDone(true);
  };

  return (
    <LobbyDialog title={t('تغيير كلمة المرور')} testId="change-password" maxWidth="max-w-sm" onClose={onClose}>
      {done ? (
        <div className="flex flex-col gap-4 text-base font-semibold leading-relaxed">
          <p role="status">{t('تغيّرت كلمة المرور، وطلع حسابك من كل الأجهزة الثانية.')}</p>
          <button type="button" data-testid="change-password-done" onClick={onClose} className={`${SUBMIT} mb-1`}>
            {t('إغلاق')}
          </button>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void submit();
          }}
          className="flex flex-col gap-3"
        >
          {/* Tells password managers which account this is */}
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden data-quiet />
          <Field
            label={t('كلمة المرور الحالية')}
            type="password"
            name="current-password"
            data-testid="change-password-old"
            autoComplete="current-password"
            maxLength={256}
            value={password}
            onChange={setPassword}
          />
          <Field
            label={t('كلمة المرور الجديدة')}
            type="password"
            name="new-password"
            data-testid="change-password-new"
            autoComplete="new-password"
            maxLength={256}
            value={newPassword}
            onChange={setNewPassword}
            hint={t('8 خانات أو أكثر')}
          />
          {problem}
          <button
            type="submit"
            data-testid="change-password-submit"
            disabled={busy || !password || !newPassword}
            className={`${SUBMIT} mb-1`}
          >
            {busy && <Spinner />}
            {t('غيّر كلمة المرور')}
          </button>
        </form>
      )}
    </LobbyDialog>
  );
};
