import React, { Suspense, useRef, useState } from 'react';
import { lazy } from '../../lazy';
import { Download, FlaskConical, History, LogOut, ShieldCheck, Trash2 } from '../Icons';
import type { Me, SignInMethod } from '@kammelhom/engine';
import { api } from '../../online/api';
import { openOutsideDiscord } from '../../discord/sdk';
import { leaveAccount, openDevSite } from '../../online/devSite';
import { explain } from '../../online/text';
import { t } from '../../i18n';
import { ConfirmDialog, LABEL, Problem, useAction } from '../lobby/OnlineParts';
import { ChangePassword } from './Password';
import { LobbyDialog } from '../lobby/LobbyParts';
import { LinkEmail, METHOD_NAMES, MethodMark, SignInMethods } from './SignIn';

interface AccountPanelProps {
  me: Me;
  inDiscord: boolean;
  onChanged: () => void;
}

type Question = SignInMethod | 'everywhere' | 'delete';

const row =
  'lobby-switch w-full min-h-12 py-2 flex items-center gap-3 rounded-lg text-base font-bold text-start cursor-pointer border-b border-[var(--night-400)] last:border-0';

/** Opens the admin page in the browser. */
const AdminLink: React.FC<{ url: string; inDiscord: boolean }> = ({ url, inDiscord }) => {
  const [stuck, setStuck] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const address = useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.getSelection()?.selectAllChildren(address.current!); // not allowed inside Discord
      setCopied(false);
    }
  };
  return (
    <section className="flex flex-col gap-2.5">
      <a
        href={url}
        target="_blank"
        rel="noopener"
        data-testid="account-admin"
        onClick={async (e) => {
          if (!inDiscord) return;
          e.preventDefault();
          setStuck(!(await openOutsideDiscord(url)));
        }}
        className="btn-go h-12 px-4 rounded-xl text-base font-bold flex items-center justify-center gap-2.5 cursor-pointer"
      >
        <ShieldCheck className="w-5 h-5" />
        {t('لوحة الإدارة')}
      </a>
      {stuck && (
        <>
          <p className="text-sm font-semibold text-[#d9c7a4]">{t('ما نقدر نفتحها من هنا. انسخ الرابط وافتحه في المتصفح.')}</p>
          <code ref={address} dir="ltr" className="lobby-field select-all rounded-xl p-3 text-center text-sm font-bold break-all">
            {url}
          </code>
          <button type="button" data-testid="account-admin-copy" onClick={() => void copy()} className="btn-sand h-11 rounded-xl text-sm font-bold cursor-pointer">
            {t('نسخ الرابط')}
          </button>
          <p role="status" className="text-sm font-bold text-[#f0c662] empty:hidden">
            {copied === null ? null : copied ? t('تم نسخ الرابط') : t('ما قدرنا ننسخه، انسخه بنفسك')}
          </p>
        </>
      )}
    </section>
  );
};

const MyGames = lazy(() => import('../replay/MyGames'));

/** The player's own account: name, ways to sign in, data. */
const AccountPanel: React.FC<AccountPanelProps> = ({ me, inDiscord, onChanged }) => {
  const [name, setName] = useState(me.name);
  const [question, setQuestion] = useState<Question | null>(null);
  const [changing, setChanging] = useState<'password' | 'email' | null>(null);
  const [looking, setLooking] = useState(false);
  const naming = useAction();
  const other = useAction();
  const dev = useAction();
  const clean = name.trim();
  const linked = me.methods.map((m) => m.method);
  // Discord and Google need to leave the page, which the Activity cannot do
  const canAdd = me.available.filter((m) => !linked.includes(m) && (!inDiscord || m === 'email' || m === 'password'));

  const download = async () => {
    const data = await other.run(api<Record<string, unknown>>('GET', '/me/export'));
    if (!data) return;
    const { ok: _ok, ...mine } = data;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(mine, null, 2)], { type: 'application/json' }));
    link.download = 'kammelhom-account.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const questions: Record<Question, { title: string; confirm: string; text: string; request: () => ReturnType<typeof api> }> = {
    ...(Object.fromEntries(
      (['discord', 'google', 'email', 'password'] as const).map((method) => [
        method,
        {
          title: t('إزالة {0}', t(METHOD_NAMES[method])),
          confirm: t('إزالة'),
          text: t('ما راح تقدر تدخل حسابك بهذي الطريقة إلا إذا أضفتها مرة ثانية.'),
          request: () => api('POST', '/auth/unlink', { method }),
        },
      ])
    ) as Record<SignInMethod, { title: string; confirm: string; text: string; request: () => ReturnType<typeof api> }>),
    everywhere: {
      title: t('الخروج من كل الأجهزة'),
      confirm: t('اخرج من الكل'),
      text: t('بيطلع حسابك من كل جهاز، ومن هذا الجهاز بعد.'),
      request: () => api('POST', '/auth/logout-all'),
    },
    delete: {
      title: t('حذف الحساب'),
      confirm: t('احذف حسابي'),
      text: me.guest
        ? t('بنحذف اسمك ونتايجك الحين، وما نقدر نرجعها.')
        : t('بنحذف اسمك وصورتك وطرق دخولك بعد 7 أيام. نتايجك في التنافسي والدوريات تبقى بدون اسمك، تحت «لاعب محذوف». إذا غيّرت رأيك، سجّل دخولك قبلها ويرجع حسابك.'),
      request: () => api('DELETE', '/me'),
    },
  };

  return (
    <div className="flex flex-col gap-5" data-testid="account-panel">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await naming.run(api('PATCH', '/me', { name: clean }))) onChanged();
        }}
      >
        <label htmlFor="account-name" className={`${LABEL} block mb-1.5`}>
          {t('اسمك في اللعبة')}
        </label>
        <div className="flex gap-2">
          <input
            id="account-name"
            data-testid="account-name"
            data-quiet
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={24}
            autoComplete="nickname"
            className="lobby-field write-field select-text flex-1 min-w-0 h-12 rounded-xl px-3.5 text-base font-bold"
          />
          <button
            type="submit"
            disabled={naming.busy || !clean || clean === me.name}
            className="btn-sand h-12 px-5 rounded-xl text-sm font-bold cursor-pointer"
          >
            {t('حفظ')}
          </button>
        </div>
        <Problem error={naming.error} />
      </form>

      {me.guest && !inDiscord && (
        <section>
          <h3 className={`${LABEL} mb-2`}>{t('أنت داخل كضيف. سوّ حسابك عشان ما تضيع نتايجك')}</h3>
          <SignInMethods
            methods={me.available}
            onDone={() => window.location.assign('/?signin=ok')}
          />
          <p className="mt-3 text-sm font-semibold text-[#d9c7a4] leading-relaxed">
            {t('عندك حساب من قبل؟ بندخلك عليه، ونتايجك كضيف ما تنتقل معك.')}
          </p>
        </section>
      )}

      {!me.guest && (
        <section>
          <h3 className={`${LABEL} mb-1`}>{t('طرق الدخول')}</h3>
          {me.methods.map(({ method, label }) => (
            <div key={method} data-way={method} className="sign-way min-h-14 flex items-center gap-3">
              <MethodMark method={method} />
              <div className="flex-1 min-w-0 leading-tight">
                <div className="text-base font-bold">{t(METHOD_NAMES[method])}</div>
                <bdi className="block text-sm font-semibold text-[#d9c7a4] truncate">{label}</bdi>
              </div>
              {(method === 'password' || (method === 'email' && me.available.includes('email'))) && (
                <button
                  type="button"
                  data-testid={`change-${method}-open`}
                  aria-label={method === 'password' ? t('تغيير كلمة المرور') : t('تغيير البريد')}
                  onClick={() => setChanging(method)}
                  className="lobby-quiet h-11 px-3 rounded-xl text-sm font-bold cursor-pointer"
                >
                  {t('تغيير')}
                </button>
              )}
              {linked.length > 1 && (
                <button
                  type="button"
                  data-testid={`unlink-${method}`}
                  onClick={() => setQuestion(method)}
                  className="lobby-quiet h-11 px-3 rounded-xl text-sm font-bold cursor-pointer"
                >
                  {t('إزالة')}
                </button>
              )}
            </div>
          ))}
          {linked.length === 1 && (
            <p className="text-sm font-semibold text-[#d9c7a4]">
              {explain({ ok: false, code: 'LAST_METHOD' })}
            </p>
          )}
          {canAdd.length > 0 && (
            <div className="mt-5" data-testid="account-link">
              <h3 className="text-base font-bold">{t('اربط حسابك بطريقة ثانية')}</h3>
              <p className="mt-0.5 mb-3 text-sm font-semibold text-[#d9c7a4] leading-relaxed">
                {t('كلها تدخلك نفس الحساب بنفس رتبتك ونتايجك.')}
              </p>
              <SignInMethods methods={canAdd} link onDone={onChanged} />
            </div>
          )}
        </section>
      )}

      {me.adminUrl && <AdminLink url={me.adminUrl} inDiscord={inDiscord} />}

      {me.canOpenDev && (
        <section className="flex flex-col gap-2.5">
          <button
            type="button"
            data-testid="account-open-dev"
            disabled={dev.busy}
            onClick={() => void dev.run(openDevSite())}
            className="btn-sand h-12 px-4 rounded-xl text-base font-bold flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <FlaskConical className="w-5 h-5" />
            {t('افتح نسخة التطوير')}
          </button>
          <Problem error={dev.error} />
        </section>
      )}

      <section>
        <h3 className={`${LABEL} mb-1`}>{t('بياناتك')}</h3>
        <button type="button" data-testid="account-games" onClick={() => setLooking(true)} className={row}>
          <History className="w-5 h-5" />
          {t('شف صكاتي')}
        </button>
        <button type="button" data-testid="account-download" disabled={other.busy} onClick={() => void download()} className={row}>
          <Download className="w-5 h-5" />
          {t('نزّل بياناتي')}
        </button>
      </section>

      <section>
        <h3 className={`${LABEL} mb-1`}>{me.guest || inDiscord ? t('حذف الحساب') : t('الخروج والحذف')}</h3>
        {!me.guest && !inDiscord && (
          <>
            <button
              type="button"
              data-testid="account-signout"
              disabled={other.busy}
              onClick={async () => (await other.run(api('POST', '/auth/logout'))) && void leaveAccount()}
              className={row}
            >
              <LogOut className="w-5 h-5" />
              {t('تسجيل الخروج')}
            </button>
            <button type="button" onClick={() => setQuestion('everywhere')} className={row}>
              <LogOut className="w-5 h-5" />
              {t('الخروج من كل الأجهزة')}
            </button>
          </>
        )}
        <button type="button" data-testid="account-delete" onClick={() => setQuestion('delete')} className={`${row} account-delete`}>
          <Trash2 className="w-5 h-5" />
          {t('حذف الحساب')}
        </button>
        <Problem error={other.error} />
      </section>

      {looking && <Suspense fallback={null}><MyGames onClose={() => setLooking(false)} /></Suspense>}
      {changing === 'password' && (
        <ChangePassword
          username={me.methods.find((m) => m.method === 'password')?.label ?? ''}
          onClose={() => setChanging(null)}
        />
      )}
      {changing === 'email' && (
        <LobbyDialog title={t('تغيير البريد')} testId="change-email-dialog" maxWidth="max-w-sm" onClose={() => setChanging(null)}>
          <LinkEmail
            change
            onDone={() => {
              setChanging(null);
              onChanged();
            }}
          />
        </LobbyDialog>
      )}
      {question && (
        <ConfirmDialog
          title={questions[question].title}
          danger={question === 'delete'}
          confirm={questions[question].confirm}
          request={questions[question].request}
          onClose={() => setQuestion(null)}
          signInFirst={
            question !== 'delete'
              ? undefined
              : inDiscord
                ? t('عشان نتأكد أنه أنت، سكّر اللعبة وافتحها من جديد، وبعدها احذف حسابك.')
                : t('عشان نتأكد أنه أنت، سجّل خروجك وادخل مرة ثانية، وبعدها احذف حسابك.')
          }
          onDone={() => {
            if (question === 'everywhere' || question === 'delete') return void leaveAccount();
            setQuestion(null);
            onChanged();
          }}
        >
          <p>{questions[question].text}</p>
        </ConfirmDialog>
      )}
    </div>
  );
};
export default AccountPanel;
