import React, { useCallback, useEffect, useState } from 'react';
import type { AdminMe, SiteConfig } from '@kammelhom/engine';
import { apiFetch, isRunningInsideDiscord } from '../discord/sdk';
import { useApi, type Failure } from '../online/api';
import { setLang, t, useLang } from '../i18n';
import { DiscordMark } from '../components/lobby/LobbyParts';
import { Button, Failed, Loading, StaffContext, useEvery, type Staff } from './ui';
import { startSignIn } from './route';

/** The game, from the admin page beside it. */
export const GAME = './';

export const LanguageButton: React.FC<{ className?: string }> = ({ className }) => {
  const other = useLang() === 'ar' ? 'en' : 'ar';
  return (
    <Button kind="quiet" lang={other} onClick={() => setLang(other)} className={className}>
      {other === 'en' ? 'English' : 'العربية'}
    </Button>
  );
};

const Box: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <main className="min-h-dvh flex items-center justify-center p-4">
    <div className="adm-card w-full max-w-md p-5 sm:p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{title}</h1>
        <LanguageButton />
      </div>
      {children}
    </div>
  </main>
);

const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
    <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3.01c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24z" />
    <path fill="#FBBC05" d="M5.28 14.28a7.2 7.2 0 0 1 0-4.56V6.61H1.27a12 12 0 0 0 0 10.78l4.01-3.11z" />
    <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.43-3.44A11.97 11.97 0 0 0 1.27 6.61l4.01 3.11C6.22 6.88 8.87 4.77 12 4.77z" />
  </svg>
);

/** Which site this is, for somebody the server does not know yet. This answer has no `ok` in it, unlike the others. */
function useSite(known?: AdminMe['site']) {
  const [site, setSite] = useState<AdminMe['site'] | 'unknown' | undefined>(known);
  const ask = useCallback(async () => {
    try {
      const res = await apiFetch('/config');
      setSite(((await res.json()) as SiteConfig).site ?? 'unknown');
    } catch {
      setSite('unknown');
    }
  }, []);
  useEffect(() => {
    if (!known) void ask();
  }, [known, ask]);
  return { site: known ?? site, ask };
}

const SignIn: React.FC<{ site?: AdminMe['site']; failed: boolean }> = ({ site: known, failed }) => {
  const { site, ask } = useSite(known);
  return (
    <Box title={t('لوحة الإدارة')}>
      <p className="text-base font-semibold">{t('سجّل دخولك للوحة الإدارة، حتى لو كنت داخل اللعبة.')}</p>
      {failed && <p role="alert" className="text-sm font-bold text-[#f0c662]">{t('ما اكتمل تسجيل الدخول، حاول مرة ثانية')}</p>}
      {site === 'dev' ? (
        <Button kind="main" onClick={() => startSignIn('door')} className="min-h-12 text-base">
          {t('ادخل بحسابك في الموقع الأصلي')}
        </Button>
      ) : site === 'real' ? (
        <>
          <Button kind="main" icon={<DiscordMark />} onClick={() => startSignIn('discord')} className="min-h-12 text-base">
            {t('الدخول بديسكورد')}
          </Button>
          <button
            type="button"
            onClick={() => startSignIn('google')}
            className="btn-google min-h-12 px-4 rounded-xl border-2 border-[var(--line)] text-base font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <GoogleMark />
            {t('الدخول بـ Google')}
          </button>
        </>
      ) : site === 'unknown' ? (
        <Failed error={{ ok: false, code: 'UNAVAILABLE' }} onRetry={() => void ask()} />
      ) : (
        <Loading rows={2} />
      )}
      <Button kind="quiet" href={GAME}>{t('ارجع للعبة')}</Button>
    </Box>
  );
};

const DOOR_KEY = 'kammelhom_admin_door';

/** The dev site answers nobody without a pass from the real site, so the page goes to fetch one. Once: after that, a button. */
const NoPass: React.FC<{ error: Failure; signInFailed: boolean; onRetry: () => void }> = ({ error, signInFailed, onRetry }) => {
  const { site } = useSite();
  const [asked] = useState(() => signInFailed || sessionStorage.getItem(DOOR_KEY) !== null);
  const goes = site === 'dev' && !asked && !isRunningInsideDiscord();
  useEffect(() => {
    if (!goes) return;
    sessionStorage.setItem(DOOR_KEY, 'asked');
    startSignIn('door');
  }, [goes]);
  if (site === 'dev' && asked) return <SignIn site="dev" failed />;
  return (
    <main className="min-h-dvh max-w-md mx-auto p-4 flex flex-col justify-center">
      {goes || !site ? <Loading rows={3} /> : <Failed error={error} onRetry={onRetry} />}
    </main>
  );
};

const Leave: React.FC = () => {
  useEffect(() => window.location.replace(GAME), []);
  return null;
};

/** Lets in only people with a role. The server checks every request again. */
export const Gate: React.FC<{ signInFailed: boolean; children: React.ReactNode }> = ({ signInFailed, children }) => {
  const { data: me, error, reload } = useApi<AdminMe>('/admin/me');
  useEvery(5 * 60_000, reload);
  const isIn = Boolean(me);
  useEffect(() => {
    if (isIn) sessionStorage.removeItem(DOOR_KEY);
  }, [isIn]);
  if (!me && error?.code === 'NOT_ALLOWED') return <NoPass error={error} signInFailed={signInFailed} onRetry={() => void reload()} />;
  // Signed out or without a role by now: the server decides again what this address shows
  if (error?.code === 'NOT_FOUND') return <Leave />;
  if (!me) {
    return (
      <main className="min-h-dvh max-w-md mx-auto p-4 flex flex-col justify-center">
        {error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading rows={3} />}
      </main>
    );
  }
  if (me.role) return <StaffContext.Provider value={me as Staff}>{children}</StaffContext.Provider>;
  return <SignIn site={me.site} failed={signInFailed} />;
};
