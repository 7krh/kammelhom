import type { SignInMethod } from '@kammelhom/engine';
import type { Mail } from './mailer.js';

export type Language = 'ar' | 'en';
type Content = Omit<Mail, 'to'>;

/** Nothing here is escaped, so it must never contain text a player wrote. */
function page(lang: Language, title: string, lines: string[], code?: string): string {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const codeLine = `<p dir="ltr" style="margin:16px 0;font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center">${code}</p>`;
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<body style="margin:0;padding:24px;background:#f6efe2;color:#33261a;font-family:'Segoe UI',Tahoma,Arial,sans-serif">
<div dir="${dir}" style="max-width:440px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e0d3bb;border-radius:12px;font-size:16px;line-height:1.7">
<h1 style="margin:0 0 12px;font-size:20px">${title}</h1>
${code ? codeLine : ''}
${lines.map((line) => `<p style="margin:0 0 8px">${line}</p>`).join('\n')}
</div>
</body>
</html>`;
}

const CODE_TEXT = {
  ar: {
    subject: 'رمز التأكيد في كملهم',
    title: 'رمز التأكيد',
    lines: ['الرمز صالح لمدة 10 دقائق ولمرة وحدة.', 'لا تعطيه أحد. إذا ما طلبته، تجاهل هذي الرسالة.'],
  },
  en: {
    subject: 'Your Kammelhom code',
    title: 'Your code',
    lines: ['It works once, for 10 minutes.', 'Do not share it. If you did not ask for it, ignore this message.'],
  },
};

export function codeMail(code: string, lang: Language): Content {
  const { subject, title, lines } = CODE_TEXT[lang];
  return { subject, text: [`${title}: ${code}`, '', ...lines].join('\n'), html: page(lang, title, lines, code) };
}

const METHOD_NAMES: Record<Language, Record<SignInMethod, string>> = {
  ar: { discord: 'ديسكورد', google: 'Google', email: 'البريد', password: 'اسم المستخدم' },
  en: { discord: 'Discord', google: 'Google', email: 'email', password: 'username' },
};

/** What happened to an account. `email`: another address took the place of the one this goes to. */
export type Notice = { added: SignInMethod } | { removed: SignInMethod } | 'password' | 'email';

/** Title, and what to know, in both languages: we do not store which one the player reads. */
function noticeText(notice: Notice): Record<Language, [title: string, ...lines: string[]]> {
  if (notice === 'password') {
    return {
      ar: ['تغيّرت كلمة مرورك', 'كلمة مرور حسابك في كملهم تغيّرت.', 'إذا ما كنت أنت، اضغط «نسيت كلمة المرور» وحط وحدة جديدة.'],
      en: ['Your password was changed', 'The password of your Kammelhom account was changed.', 'If this was not you, press "Forgot your password" and choose a new one.'],
    };
  }
  if (notice === 'email') {
    return {
      ar: ['تغيّر بريد حسابك', 'حسابك في كملهم صار على بريد ثاني، وهذا آخر شيء نرسله هنا.', 'إذا ما كنت أنت، ادخل حسابك وغيّر كلمة المرور والبريد.'],
      en: ['The email of your account was changed', 'Your Kammelhom account now uses another email, and this is the last message to this one.', 'If this was not you, sign in and change your password and email.'],
    };
  }
  if ('removed' in notice) {
    return {
      ar: ['انشالت طريقة دخول من حسابك', `ما عاد تقدر تدخل حسابك في كملهم عن طريق ${METHOD_NAMES.ar[notice.removed]}.`, 'إذا ما كنت أنت، ادخل حسابك وغيّر كلمة المرور، واختر «الخروج من كل الأجهزة».'],
      en: ['A way to sign in was removed', `You can no longer sign in to your Kammelhom account with ${METHOD_NAMES.en[notice.removed]}.`, 'If this was not you, sign in, change your password, and choose "Sign out everywhere".'],
    };
  }
  return {
    ar: ['أضفنا طريقة دخول جديدة لحسابك', `الآن تقدر تدخل حسابك في كملهم عن طريق ${METHOD_NAMES.ar[notice.added]}.`, 'إذا ما كنت أنت، ادخل حسابك واحذفها، واختر «الخروج من كل الأجهزة».'],
    en: ['A new way to sign in was added', `You can now sign in to your Kammelhom account with ${METHOD_NAMES.en[notice.added]}.`, 'If this was not you, sign in, remove it, and choose "Sign out everywhere".'],
  };
}

export function noticeMail(notice: Notice): Content {
  const { ar: [titleAr, ...ar], en: [titleEn, ...en] } = noticeText(notice);
  const english = `<span lang="en" dir="ltr" style="display:block;margin-top:16px;text-align:left"><strong>${titleEn}</strong><br>${en.join('<br>')}</span>`;
  return {
    subject: `${titleAr} | ${titleEn}`,
    text: [titleAr, ...ar, '', titleEn, ...en].join('\n'),
    html: page('ar', titleAr, [...ar, english]),
  };
}
