import React, { useState } from 'react';
import { FOREVER, type AdminLogLine, type LogAction, type MatchKind, type PlayMode } from '@kammelhom/engine';
import { usePages } from '../../online/api';
import { dayAndTime, playerName } from '../../online/text';
import { t } from '../../i18n';
import { Empty, Failed, KIND_NAMES, Loading, More, Page, Problem, QUIET, ROLE_NAMES, RoleMark, Row, useStaff } from '../ui';
import { href } from '../route';
import { MODE_NAMES } from './modes';
import '../english/sections';

const ACTIONS: Record<LogAction, string> = {
  ban: 'إيقاف',
  mute: 'منع كتابة',
  rankedBan: 'منع من التنافسي',
  rename: 'تغيير اسم',
  note: 'ملاحظات',
  signOut: 'تطليع من الأجهزة',
  nothing: 'بلاغات ما فيها شيء',
  undo: 'تراجع عن قرار',
  role: 'أدوار',
  season: 'المواسم',
  message: 'رسالة للكل',
  pause: 'توقيف اللعب',
  words: 'كلمات ممنوعة',
  say: 'رسايل للجلسات',
  tell: 'رسايل للاعبين',
  devSite: 'موقع التجربة',
  hidePicture: 'شيل صور',
  showPicture: 'رجوع صور',
  kick: 'تطليع من جلسات',
  watch: 'مشاهدة جلسات',
  warn: 'إنذارات',
  follow: 'متابعة لاعبين',
  unfollow: 'شيل المتابعة',
  points: 'تعديل نقاط',
  resetRank: 'تصفير رتب',
  undoMatch: 'إلغاء صكات تنافسية',
  play: 'طريقة اللعب',
  plan: 'أشياء مجدولة',
  discord: 'منشورات ديسكورد',
  endGame: 'إنهاء جلسات',
  tool: 'أدوات التجربة',
  restart: 'إعادة تشغيل السيرفر',
  answer: 'ردود الدعم',
  closeTicket: 'رسايل دعم تقفلت',
  openTicket: 'رسايل دعم انفتحت',
  publish: 'نشر على GitHub',
};

/** "للأبد", or "إلى" with the day and time. */
export const endOf = (until: number) => (until >= FOREVER ? t('للأبد') : t('إلى {0}', dayAndTime(until)));
/** A name inside a sentence of the other direction. */
export const nameIn = (name: string) => `\u2068${playerName(name)}\u2069`;

/** Who did what to whom, in one sentence. */
function sentence({ action, by, about, until = 0, oldName, text, role, points }: AdminLogLine): string {
  const who = nameIn(by.name);
  const whom = nameIn(about?.name ?? '');
  switch (action) {
    case 'ban':
      return until ? t('{0} أوقف {1} {2}', who, whom, endOf(until)) : t('{0} رجّع {1} يلعب', who, whom);
    case 'mute':
      return until ? t('{0} منع {1} من الكتابة {2}', who, whom, endOf(until)) : t('{0} رجّع {1} يكتب', who, whom);
    case 'rankedBan':
      return until ? t('{0} منع {1} من التنافسي {2}', who, whom, endOf(until)) : t('{0} رجّع {1} للتنافسي', who, whom);
    case 'rename':
      return oldName ? t('{0} غيّر اسم {1}، وكان {2}', who, whom, nameIn(oldName)) : t('{0} غيّر اسم {1}', who, whom);
    case 'note':
      return t('{0} كتب ملاحظة عن {1}', who, whom);
    case 'signOut':
      return t('{0} طلّع {1} من كل أجهزته', who, whom);
    case 'nothing':
      return t('{0} شاف بلاغ عن {1}، وما فيه شيء', who, whom);
    case 'undo':
      return t('{0} تراجع عن قراره في بلاغ عن {1}', who, whom);
    case 'role':
      return role ? t('{0} عطى {1} دور {2}', who, whom, t(ROLE_NAMES[role])) : t('{0} شال دور {1}', who, whom);
    case 'season':
      return t('{0} حفظ موسم', who);
    case 'message':
      return text ? t('{0} عرض رسالة للكل', who) : t('{0} شال الرسالة اللي للكل', who);
    case 'pause':
      return until ? t('{0} وقّف نوع لعب', who) : t('{0} رجّع نوع لعب', who);
    case 'words':
      return t('{0} عدّل الكلمات الممنوعة', who);
    case 'say':
      return t('{0} كتب لجلسة', who);
    case 'tell':
      return t('{0} أرسل رسالة إلى {1}', who, whom);
    case 'hidePicture':
      return t('{0} شال صورة {1}', who, whom);
    case 'showPicture':
      return t('{0} سمح لـ{1} بصورة', who, whom);
    case 'kick':
      return t('{0} طلّع {1} من جلسته', who, whom);
    case 'warn':
      return t('{0} أعطى {1} إنذار', who, whom);
    case 'follow':
      return t('{0} حط {1} تحت المتابعة', who, whom);
    case 'unfollow':
      return t('{0} شال {1} من المتابعة', who, whom);
    case 'points':
      return t('{0} غيّر نقاط {1} من {2} إلى {3}', who, whom, points?.[0] ?? 0, points?.[1] ?? 0);
    case 'resetRank':
      return t('{0} صفّر رتبة {1}', who, whom);
    case 'play':
      return t('{0} غيّر طريقة اللعب', who);
    case 'plan':
      return until ? t('{0} جدول شيء', who) : t('{0} شال شيء من الجدول', who);
    case 'discord':
      return t('{0} نزّل منشور في ديسكورد', who);
    case 'undoMatch':
      return t('{0} ألغى نتيجة صكة تنافسية', who);
    case 'watch':
      return t('{0} شاهد جلسة', who);
    case 'endGame':
      return t('{0} أنهى جلسة', who);
    case 'devSite':
      return text === 'wake' ? t('{0} شغّل موقع التجربة', who) : t('{0} طفّى موقع التجربة', who);
    case 'restart':
      return t('{0} أعاد تشغيل سيرفر اللعب', who);
    case 'answer':
      return t('{0} رد على {1} في الدعم', who, whom);
    case 'closeTicket':
      return t('{0} قفل رسالة {1} في الدعم', who, whom);
    case 'openTicket':
      return t('{0} فتح رسالة {1} في الدعم', who, whom);
    case 'publish':
      return t('{0} نشر على GitHub شيء كتبه {1}', who, whom);
    case 'tool':
      return t('{0} استخدم أداة تجربة', who);
  }
}

/** Some lines hold a code instead of words. */
function textOf({ action, text = '' }: AdminLogLine): string {
  if (action === 'devSite') return '';
  if (action === 'endGame' || action === 'watch') return t(KIND_NAMES[text as MatchKind]);
  if (action === 'plan') return text.split('\n').map((l) => (l in MODE_NAMES ? t(MODE_NAMES[l as PlayMode]) : l)).join('\n');
  return action === 'pause' ? t(MODE_NAMES[text as PlayMode] ?? text) : text;
}

/** `linked`: a line opens the player it is about, or the game. */
export const LogLines: React.FC<{ lines: AdminLogLine[]; linked?: boolean }> = ({ lines, linked }) => {
  const { can } = useStaff();
  const target = ({ about, game }: AdminLogLine) => {
    if (about?.name && can('players')) return href('players', about.id);
    return game && can('pastGames') ? href('games', `past-${game}`) : undefined;
  };
  return (
    <ul className="flex flex-col gap-2">
      {lines.map((l, i) => (
        <li key={`${l.at}-${i}`}>
          <Row href={linked ? target(l) : undefined} testId="admin-log-line">
            <span className="flex-1 min-w-0 leading-snug break-words">
              <span className="block text-base font-bold">{sentence(l)}</span>
              {l.text && <span dir="auto" className="block text-sm font-semibold whitespace-pre-line">{textOf(l)}</span>}
              <span className={`${QUIET} flex flex-wrap items-center gap-2 mt-0.5`}>
                {dayAndTime(l.at)}
                {l.byRole && <RoleMark role={l.byRole} />}
              </span>
            </span>
          </Row>
        </li>
      ))}
    </ul>
  );
};

const linesOf = (page: { log: AdminLogLine[] }) => page.log;

const History: React.FC = () => {
  const { can } = useStaff();
  const { rows, next, error, loading, load } = usePages<{ log: AdminLogLine[]; next?: string }, AdminLogLine>('/admin/log', linesOf);
  const [only, setOnly] = useState<LogAction | ''>('');
  const shown = rows?.filter((l) => !only || l.action === only);
  return (
    <Page title={can('log') ? t('السجل') : t('اللي سويته أنت')} onRefresh={() => load()}>
      <select
        aria-label={t('وش تبي تشوف؟')}
        data-testid="admin-log-filter"
        value={only}
        onChange={(e) => setOnly(e.target.value as LogAction | '')}
        className="lobby-field h-12 w-full sm:max-w-xs rounded-xl px-3.5 text-base font-bold"
      >
        <option value="">{t('كل شيء')}</option>
        {(Object.keys(ACTIONS) as LogAction[]).map((a) => (
          <option key={a} value={a}>{t(ACTIONS[a])}</option>
        ))}
      </select>
      {!shown ? (
        error ? <Failed error={error} onRetry={() => void load()} /> : <Loading />
      ) : (
        <div className="adm-card p-2.5 sm:p-4 flex flex-col gap-2.5">
          {shown.length > 0 ? (
            <LogLines lines={shown} linked />
          ) : (
            <Empty>{next ? t('ما طلع شيء للحين، شف المزيد') : t('ما صار شيء للحين')}</Empty>
          )}
          <Problem error={error} />
          <More next={next} loading={loading} load={load} />
        </div>
      )}
    </Page>
  );
};
export default History;
