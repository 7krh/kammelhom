import React, { useState } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import type { SignInMethod } from '@kammelhom/engine';
import { api, apiUrl } from '../../online/api';
import { clock, latinDigits, useNow } from '../../online/text';
import { useLang, t } from '../../i18n';
import { LobbyDialog, SiteLinks } from '../lobby/LobbyParts';
import { Problem, Spinner, useAction } from '../lobby/OnlineParts';
import { PasswordSignIn } from './Password';

export const METHOD_NAMES: Record<SignInMethod, string> = {
  discord: 'ديسكورد',
  google: 'Google',
  email: 'البريد',
  password: 'اسم المستخدم',
};

export const MethodMark: React.FC<{ method: SignInMethod }> = ({ method }) => {
  if (method === 'email') return <Mail className="w-5 h-5 shrink-0" />;
  if (method === 'password') return <KeyRound className="w-5 h-5 shrink-0" />;
  if (method === 'discord') {
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="currentColor" aria-hidden="true">
        <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.028C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5 shrink-0" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
};

const RESEND_MS = 60_000;

/** Two steps: the address, then the code we sent to it. */
const EmailSignIn: React.FC<{ link: boolean; onDone: () => void }> = ({ link, onDone }) => {
  const lang = useLang();
  const [email, setEmail] = useState('');
  const [sentAt, setSentAt] = useState(0);
  const [code, setCode] = useState('');
  const { busy, error, setError, run } = useAction();
  const wait = sentAt + RESEND_MS - useNow();

  const send = async () => {
    if (!(await run(api('POST', '/auth/email/start', { email: email.trim(), lang })))) return;
    setCode('');
    setSentAt(Date.now());
  };

  const verify = async (digits: string) => {
    const body = { email: email.trim(), code: digits, ...(link && { link: true }) };
    if (await run(api('POST', '/auth/email/verify', body))) onDone();
    else setCode('');
  };

  const typeCode = (text: string) => {
    const digits = latinDigits(text).replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    setError(null);
    if (digits.length === 6 && !busy) void verify(digits);
  };

  if (!sentAt) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="flex flex-col gap-2.5"
      >
        <label htmlFor="signin-email" className="text-base font-bold">
          {link ? t('اربط بريدك') : t('سوّ حسابك ببريدك')}
        </label>
        <p className="-mt-1.5 text-sm font-semibold text-[#d9c7a4] leading-relaxed">
          {link
            ? t('نرسل لك رمز تأكيد، وبعدها تقدر تدخل حسابك ببريدك.')
            : t('نرسل لك رمز وتدخل، بدون كلمة مرور. وإذا لك حساب بهذا البريد يفتح لك.')}
        </p>
        <div className="flex gap-2">
          <input
            id="signin-email"
            data-testid="signin-email"
            data-quiet
            type="email"
            dir="ltr"
            required
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="lobby-field select-text flex-1 min-w-0 h-12 rounded-xl px-3.5 text-base font-semibold"
          />
          <button
            type="submit"
            data-testid="signin-email-send"
            disabled={busy || !email.trim()}
            className="btn-sand h-12 px-4 rounded-xl text-sm font-bold flex items-center gap-1.5 cursor-pointer"
          >
            {busy && <Spinner />}
            {t('أرسل الرمز')}
          </button>
        </div>
        <Problem error={error} />
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="signin-code" className="text-base font-semibold leading-relaxed">
        {t('أرسلنا رمز من 6 أرقام إلى')} <bdi className="font-bold break-all">{email.trim()}</bdi>
      </label>
      <input
        id="signin-code"
        data-testid="signin-code"
        dir="ltr"
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(e) => typeCode(e.target.value)}
        disabled={busy}
        placeholder="------"
        className="lobby-field select-text h-16 rounded-xl ps-[0.4em] text-3xl font-bold text-center tracking-[0.4em] tabular-nums"
      />
      <Problem error={error} />
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <button
          type="button"
          onClick={() => setSentAt(0)}
          className="lobby-quiet h-11 px-2 -mx-2 rounded-xl text-sm font-bold underline underline-offset-4 cursor-pointer"
        >
          {t('غيّر البريد')}
        </button>
        <button
          type="button"
          data-testid="signin-resend"
          disabled={wait > 0 || busy}
          onClick={() => void send()}
          className="lobby-quiet h-11 px-2 -mx-2 rounded-xl text-sm font-bold underline underline-offset-4 cursor-pointer disabled:no-underline disabled:cursor-default disabled:text-[#d9c7a4]"
        >
          {wait > 0 ? t('تقدر تعيد الإرسال بعد {0}', clock(wait + 999)) : t('أعد إرسال الرمز')}
        </button>
      </div>
    </div>
  );
};

const Or: React.FC = () => (
  <div className="flex items-center gap-3 text-sm font-bold text-[#d9c7a4] before:flex-1 before:h-px before:bg-[var(--night-400)] after:flex-1 after:h-px after:bg-[var(--night-400)]">
    {t('أو')}
  </div>
);

/** In a window of its own, so password managers do not fill in the other fields of the account page. */
const LinkPassword: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="link-password"
        onClick={() => setOpen(true)}
        className="btn-sand h-12 px-4 rounded-xl text-base font-bold flex items-center justify-center gap-2.5 cursor-pointer"
      >
        <MethodMark method="password" />
        {t('أضف اسم المستخدم')}
      </button>
      {isOpen && (
        <LobbyDialog
          title={t('ادخل باسم مستخدم وكلمة مرور')}
          testId="link-password-dialog"
          maxWidth="max-w-sm"
          onClose={() => setOpen(false)}
        >
          <PasswordSignIn
            link
            onDone={() => {
              setOpen(false);
              onDone();
            }}
          />
        </LobbyDialog>
      )}
    </>
  );
};

/** The ways to sign in, or with `link` to add to this account. */
export const SignInMethods: React.FC<{
  methods: SignInMethod[];
  link?: boolean;
  /** Most likely has an account already. */
  hasAccount?: boolean;
  onDone: () => void;
}> = ({ methods, link = false, hasAccount = false, onDone }) => (
  <div className="flex flex-col gap-3">
    {!link && methods.includes('password') && (
      <>
        <PasswordSignIn start={hasAccount ? 'in' : 'new'} onDone={onDone} />
        {methods.length > 1 && <Or />}
      </>
    )}
    {methods.includes('email') && <EmailSignIn link={link} onDone={onDone} />}
    {methods.includes('email') && methods.some((m) => m !== 'email' && (link || m !== 'password')) && <Or />}
    {link && methods.includes('password') && <LinkPassword onDone={onDone} />}
    {(['discord', 'google'] as const)
      .filter((m) => methods.includes(m))
      .map((m) => (
        <a
          key={m}
          href={apiUrl(`/auth/${m}/start${link ? '?link=1' : ''}`)}
          data-testid={`signin-${m}`}
          className={`${m === 'google' ? 'btn-google' : 'btn-sand'} h-12 px-4 rounded-xl text-base font-bold flex items-center justify-center gap-2.5 cursor-pointer`}
        >
          <MethodMark method={m} />
          {link
            ? t('اربط {0}', t(METHOD_NAMES[m]))
            : m === 'google'
              ? t('تسجيل الدخول باستخدام Google')
              : t('الدخول بديسكورد')}
        </a>
      ))}
  </div>
);

const SignInDialog: React.FC<{
  available: SignInMethod[];
  /** The dev site sent the player here: the server remembers it and goes on from /dev/enter. */
  forDev?: boolean;
  onClose: () => void;
}> = ({ available, forDev = false, onClose }) => {
  return (
    <LobbyDialog title={t('ادخل أو سوّ حساب')} testId="signin-dialog" maxWidth="max-w-md" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-base font-semibold leading-relaxed">
          {forDev
            ? t('نسخة التطوير تحتاج تسجل دخولك أول.')
            : t('بحسابك تلعب تنافسي، وتسوي دوريات مع أصحابك، وتحفظ نتايجك على أي جهاز.')}
        </p>
        {available.length > 0 ? (
          <SignInMethods
            methods={available}
            hasAccount={forDev}
            onDone={() => window.location.assign(forDev ? apiUrl('/dev/enter') : '/?signin=ok')}
          />
        ) : (
          <Problem error={{ ok: false, code: 'NOT_CONFIGURED' }} />
        )}
        <p className="text-sm font-semibold text-[#d9c7a4] leading-relaxed">
          {t('عندك حساب من قبل؟ بندخلك عليه، ونتايجك كضيف ما تنتقل معك.')}
        </p>
        <SiteLinks className="text-[#d9c7a4]" />
      </div>
    </LobbyDialog>
  );
};
export default SignInDialog;
