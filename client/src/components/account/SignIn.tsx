import React, { useState } from 'react';
import { KeyRound, Mail } from '../Icons';
import type { SignInMethod } from '@kammelhom/engine';
import { apiUrl, openApiPage } from '../../discord/sdk';
import { api } from '../../online/api';
import { useLang, t } from '../../i18n';
import { DiscordMark, LobbyDialog, SiteLinks, SUPPORT_MAIL } from '../lobby/LobbyParts';
import { Problem, Spinner, useAction } from '../lobby/OnlineParts';
import { EmailCode } from './EmailCode';
import { PasswordSignIn, SignKey } from './Password';
import { usePanelGlide } from './usePanelGlide';

export const METHOD_NAMES: Record<SignInMethod, string> = {
  discord: 'ديسكورد',
  google: 'Google',
  email: 'البريد',
  password: 'اسم المستخدم',
};

export const MethodMark: React.FC<{ method: SignInMethod }> = ({ method }) => {
  if (method === 'email') return <Mail className="w-5 h-5 shrink-0" />;
  if (method === 'password') return <KeyRound className="w-5 h-5 shrink-0" />;
  if (method === 'discord') return <DiscordMark />;
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5 shrink-0" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
};

/** Two steps: the address, then the code we sent to it. With `change` it replaces the one the account has. */
export const LinkEmail: React.FC<{ change?: boolean; onDone: () => void }> = ({ change, onDone }) => {
  const lang = useLang();
  const glide = usePanelGlide();
  const [email, setEmail] = useState('');
  const [sentAt, setSentAt] = useState(0);
  const { busy, error, setError, run } = useAction();

  const send = async () => {
    if (await run(api('POST', '/auth/email/start', { email: email.trim(), lang, change }))) setSentAt(Date.now());
  };
  const verify = async (code: string) => {
    const isRight = Boolean(await run(api('POST', '/auth/email/verify', { email: email.trim(), code, link: !change, change })));
    if (isRight) onDone();
    return isRight;
  };

  if (sentAt) {
    return (
      <div ref={glide}>
        <EmailCode
          email={email.trim()}
          busy={busy}
          sentAt={sentAt}
          problem={<Problem error={error} />}
          onCode={verify}
          onType={() => setError(null)}
          onResend={() => void send()}
          onBack={() => setSentAt(0)}
        />
      </div>
    );
  }
  return (
    <div ref={glide}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="flex flex-col gap-2.5"
      >
        <label htmlFor="signin-email" className="text-base font-bold">
          {t(change ? 'بريدك الجديد' : 'اربط بريدك')}
        </label>
        <p className="-mt-1.5 text-sm font-semibold text-[#d9c7a4] leading-relaxed">
          {change ? t('نرسل رمز تأكيد للبريد الجديد، ونبلّغ القديم.') : t('نرسل لك رمز تأكيد. وإذا نسيت كلمة المرور، ترجع لحسابك ببريدك.')}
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
            className="lobby-field write-field select-text flex-1 min-w-0 h-12 rounded-xl px-3.5 text-base font-semibold"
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
    </div>
  );
};

const Or: React.FC = () => (
  <div className="sign-or flex items-center gap-3 text-sm font-bold text-[#d9c7a4]">
    {t('أو')}
  </div>
);

/** In a window of its own, so password managers do not fill in the other fields of the account page. */
const LinkPassword: React.FC<{ withEmail: boolean; onDone: () => void }> = ({ withEmail, onDone }) => {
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
            withEmail={withEmail}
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
}> = ({ methods, link = false, hasAccount = false, onDone }) => {
  const startOf = (m: SignInMethod) => `/auth/${m}/start${link ? '?link=1' : ''}`;
  return (
    <div className="flex flex-col gap-3">
      {!link && methods.includes('password') && (
        <>
          <PasswordSignIn start={hasAccount ? 'in' : 'new'} withEmail={methods.includes('email')} onDone={onDone} />
          {methods.some((m) => m === 'discord' || m === 'google') && <Or />}
        </>
      )}
      {link && methods.includes('email') && <LinkEmail onDone={onDone} />}
      {link && methods.includes('email') && methods.length > 1 && <Or />}
      {link && methods.includes('password') && <LinkPassword withEmail={methods.includes('email')} onDone={onDone} />}
      {(['discord', 'google'] as const)
        .filter((m) => methods.includes(m))
        .map((m) => (
          <a
            key={m}
            href={apiUrl(startOf(m))}
            onClick={(e) => {
              if (e.ctrlKey || e.metaKey || e.shiftKey) return;
              e.preventDefault();
              void openApiPage(startOf(m));
            }}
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
};

const SignInDialog: React.FC<{
  available: SignInMethod[];
  /** The dev site sent the player here: the server remembers it and goes on from /dev/enter. */
  forDev?: boolean;
  onClose: () => void;
}> = ({ available, forDev = false, onClose }) => {
  return (
    <LobbyDialog title={<>{t('ادخل أو سوّ حساب')}<SignKey /></>} testId="signin-dialog" maxWidth="max-w-md" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-base font-semibold leading-relaxed">
          {forDev
            ? t('سجّل دخولك عشان تكمّل.')
            : t('بحسابك تلعب تنافسي، وتسوي دوريات مع أصحابك، وتحفظ نتايجك على أي جهاز.')}
        </p>
        {available.length > 0 ? (
          <SignInMethods
            methods={available}
            hasAccount={forDev}
            onDone={() => (forDev ? void openApiPage('/dev/enter') : window.location.assign('/?signin=ok'))}
          />
        ) : (
          <Problem error={{ ok: false, code: 'NOT_CONFIGURED' }} />
        )}
        <p className="text-sm font-semibold text-[#d9c7a4] leading-relaxed">
          {t('عندك حساب من قبل؟ بندخلك عليه، ونتايجك كضيف ما تنتقل معك.')}
        </p>
        <p className="text-sm font-semibold text-[#d9c7a4] leading-relaxed">
          {t('ما تقدر تدخل حسابك؟ اكتب لنا على')} <bdi className="select-all font-bold text-[#f8ebcf]">{SUPPORT_MAIL}</bdi>
        </p>
        <SiteLinks className="text-[#d9c7a4]" />
      </div>
    </LobbyDialog>
  );
};
export default SignInDialog;
