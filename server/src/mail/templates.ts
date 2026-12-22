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
    subject: 'رمز الدخول إلى كملهم',
    title: 'رمز الدخول',
    lines: ['الرمز صالح لمدة 10 دقائق ولمرة وحدة.', 'لا تعطيه أحد. إذا ما طلبته، تجاهل هذي الرسالة.'],
  },
  en: {
    subject: 'Your Kammelhom sign-in code',
    title: 'Your sign-in code',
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

/** In both languages, because we do not store which one the player reads. */
export function linkedMail(method: SignInMethod): Content {
  const ar = [
    `الآن تقدر تدخل حسابك في كملهم عن طريق ${METHOD_NAMES.ar[method]}.`,
    'إذا ما كنت أنت، ادخل حسابك واحذفها، واختر «الخروج من كل الأجهزة».',
  ];
  const en = [
    `You can now sign in to your Kammelhom account with ${METHOD_NAMES.en[method]}.`,
    'If this was not you, sign in, remove it, and choose "Sign out everywhere".',
  ];
  const [titleAr, titleEn] = ['أضفنا طريقة دخول جديدة لحسابك', 'A new way to sign in was added'];
  const english = `<span lang="en" dir="ltr" style="display:block;margin-top:16px;text-align:left"><strong>${titleEn}</strong><br>${en.join('<br>')}</span>`;
  return {
    subject: `${titleAr} | ${titleEn}`,
    text: [titleAr, ...ar, '', titleEn, ...en].join('\n'),
    html: page('ar', titleAr, [...ar, english]),
  };
}
