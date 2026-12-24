import { useEffect, useState } from 'react';
import { FOREVER, rankAt, stepAt, type RankId } from '@kammelhom/engine';
import { dir, t } from '../i18n';
import type { Failure } from './api';
import './english';

export const RANK_NAMES: Record<RankId, string> = {
  bronze: 'برونزي',
  silver: 'فضي',
  gold: 'ذهبي',
  platinum: 'بلاتيني',
  emerald: 'زمردي',
  diamond: 'ألماسي',
  elite: 'نخبة',
  kammelhom: 'كمّلهم',
};

/** "ذهبي 2". The last rank has no steps. */
export function rankName(points: number): string {
  const step = stepAt(points);
  return t(RANK_NAMES[rankAt(points)]) + (step ? ` ${step}` : '');
}

const UNITS = {
  day: ['يوم واحد', 'يومين', '{0} أيام', '{0} يوم'],
  hour: ['ساعة', 'ساعتين', '{0} ساعات', '{0} ساعة'],
  minute: ['دقيقة', 'دقيقتين', '{0} دقايق', '{0} دقيقة'],
  point: ['نقطة', 'نقطتين', '{0} نقاط', '{0} نقطة'],
  match: ['صكة وحدة', 'صكتين', '{0} صكات', '{0} صكة'],
  player: ['لاعب واحد', 'لاعبين', '{0} لاعبين', '{0} لاعب'],
} as const;

/** "3 أيام": Arabic has its own words for one, two and a few. */
export function count(n: number, unit: keyof typeof UNITS): string {
  const [one, two, few, many] = UNITS[unit];
  const rest = n % 100;
  return t(n === 1 ? one : n === 2 ? two : rest >= 3 && rest <= 10 ? few : many, n);
}

/** A deleted player's name is empty. Nobody chose "لاعب": that is a guest or a new account. */
export const playerName = (name: string) => (name === 'لاعب' ? t(name) : name || t('لاعب محذوف'));

/** A length of time in its biggest unit. */
export function span(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return count(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 48 ? count(hours, 'hour') : count(Math.round(hours / 24), 'day');
}

/** 1:05 */
export function clock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

const format = (at: number, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(dir() === 'rtl' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', options).format(at);
export const day = (at: number) => format(at, { day: 'numeric', month: 'long' });
export const dayAndTime = (at: number) =>
  format(at, { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

/** The time now, every second. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function explain({ code, retryAt, tooFast }: Failure): string {
  const wait = retryAt && retryAt > Date.now() ? span(retryAt - Date.now()) : null;
  switch (code) {
    case 'SIGN_IN_REQUIRED':
      return t('سجّل دخولك أول');
    case 'RANKED_CLOSED':
      return t('اللعب التنافسي مقفل الحين');
    case 'RANKED_BANNED':
      return t('حسابك ممنوع من اللعب التنافسي');
    case 'IN_MATCH':
      return t('عندك صكة ما خلصت، كمّلها أول');
    case 'NOT_FOUND':
      return t('ما لقيناه، تأكد من الكود');
    case 'NOT_ALLOWED':
      return t('ما عندك صلاحية لهذا');
    case 'FULL':
      return t('العدد مكتمل');
    case 'ENDED':
      return t('انتهى وقته');
    case 'INVALID':
      return t('تأكد من اللي كتبته وحاول مرة ثانية');
    case 'LIMIT':
      return wait ? t('محاولات كثيرة، ارجع بعد {0}', wait) : t(tooFast ? 'محاولات كثيرة، انتظر قليلاً' : 'وصلت الحد المسموح');
    case 'USED_BY_OTHER':
      return t('هذي الطريقة مربوطة بحساب ثاني');
    case 'LAST_METHOD':
      return t('هذي طريقة دخولك الوحيدة، أضف غيرها قبل تشيلها');
    case 'BANNED':
      return wait && retryAt! < FOREVER ? t('حسابك موقوف، يرجع بعد {0}', wait) : t('حسابك موقوف عن اللعب مع الناس');
    case 'PAUSED':
      return t('وقّفنا اللعب مع الناس شوي. تقدر تلعب ضد الكمبيوتر.');
    case 'FRESH_SIGN_IN':
      return t('هذا يحتاج تسجل دخولك من جديد');
    case 'ALREADY_DONE':
      return t('أحد سبقك وخلّصها');
    case 'BAD_NAME':
      return t('هذا الاسم ما ينفع، اختر غيره');
    case 'WRONG_CODE':
      return t('الرمز غلط أو انتهى وقته');
    case 'WRONG_PASSWORD':
      return t('اسم المستخدم أو كلمة المرور غلط');
    case 'INVALID_EMAIL':
      return t('تأكد من البريد');
    case 'EMAIL_TAKEN':
      return t('هذا البريد له حساب. ادخل من «عندي حساب»، أو غيّر كلمة المرور إذا نسيتها.');
    case 'NO_USERNAME':
      return t('ما فيه حساب باسم مستخدم على هذا البريد');
    case 'NAME_TAKEN':
      return t('اسم المستخدم هذا محجوز، اختر غيره');
    case 'NOT_CONFIGURED':
      return t('هذي الخدمة غير متاحة الحين');
    default:
      return t('ما قدرنا نوصل للسيرفر، حاول بعد شوي');
  }
}
