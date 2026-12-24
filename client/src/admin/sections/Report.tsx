import React, { useEffect, useRef, useState } from 'react';
import {
  FOREVER, MODERATOR_LONGEST_MS, STAFF_RANKS, WARNINGS_FULL,
  type AdminDecision, type AdminReport, type AdminReportDetail, type EarlierReport, type ReportDecision, type StaffRole,
} from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { count, day, dayAndTime, explain, span } from '../../online/text';
import { t } from '../../i18n';
import {
  Button, Card, ConfirmBox, DAY, Empty, Failed, Field, KIND_NAMES, Loading, Page, Person, Problem, QUIET, RoleMark,
  showDone, showUndo, useAction, useStaff,
} from '../ui';
import { go, href } from '../route';
import { ReadyReplies } from './ReadyReplies';
import { LogLines, endOf, nameIn } from './History';
import { REASONS, ReportList, SPLIT, loadReports, nextAfter } from './Reports';
import './report.css';
import '../english/sections';

const RESULTS: Record<ReportDecision['action'], string> = {
  nothing: 'ما كان فيه شيء',
  warn: 'انعطى إنذار',
  ban: 'انوقف',
  mute: 'انمنع من الكتابة',
  rename: 'تغيّر اسمه',
};

export const TERMS = [
  ['يوم', DAY],
  ['أسبوع', 7 * DAY],
  ['للأبد', FOREVER],
] as const;
/** From this moment. */
export const untilOf = (ms: number) => (ms === FOREVER ? FOREVER : Date.now() + ms);

export const isBelow = (role: StaffRole | undefined, mine: StaffRole) =>
  !role || STAFF_RANKS.indexOf(role) < STAFF_RANKS.indexOf(mine);

/** What is asked before somebody is banned for good. */
export const BanForGood: React.FC<{ name: string } & Pick<React.ComponentProps<typeof ConfirmBox>, 'request' | 'onDone' | 'onClose'>> = ({ name, ...box }) => (
  <ConfirmBox title={t('إيقاف {0} للأبد؟', nameIn(name))} verb={t('أوقفه')} {...box}>
    <p>{t('يكمّل صكته، وبعدها يلعب ضد الكمبيوتر بس.')}</p>
  </ConfirmBox>
);

export const EarlierReports: React.FC<{ reports: EarlierReport[] }> = ({ reports }) =>
  reports.length === 0 ? (
    <p className={QUIET}>{t('ما عليه بلاغات ثانية')}</p>
  ) : (
    <ul className="flex flex-col gap-2">
      {reports.map((r, i) => (
        <li key={`${r.at}-${i}`} className="online-row rounded-xl px-3.5 py-2.5 leading-snug">
          <span className="block text-base font-bold">{t(REASONS[r.reason])}</span>
          <span className={QUIET}>
            {day(r.at)} · {r.action ? t(RESULTS[r.action]) : t('ينتظر قرار')}
          </span>
        </li>
      ))}
    </ul>
  );

/** Facts in two columns. Rows without a value are left out. */
export const Facts: React.FC<{ facts: (readonly [string, React.ReactNode])[] }> = ({ facts }) => (
  <dl className="grid grid-cols-2 xl:grid-cols-3 gap-x-4 gap-y-3">
    {facts.map(([label, value]) =>
      value ? (
        <div key={label} className="min-w-0 leading-snug">
          <dt className={QUIET}>{label}</dt>
          <dd className="text-base font-bold break-words">{value}</dd>
        </div>
      ) : null
    )}
  </dl>
);

/** The end of a penalty that is still running. */
export const running = (until?: number) => until !== undefined && until > Date.now() && endOf(until);

const doneText = (name: string, { action, until = 0 }: ReportDecision): string => {
  if (action === 'ban') return t('انوقف {0} {1}', nameIn(name), endOf(until));
  if (action === 'mute') return t('انمنع {0} من الكتابة {1}', nameIn(name), endOf(until));
  if (action === 'warn') return t('انرسل إنذار إلى {0}', nameIn(name));
  return action === 'rename' ? t('تغيّر الاسم إلى {0}', nameIn(name)) : t('تسكّر البلاغ عن {0}', nameIn(name));
};

type Saved = { report: AdminReport };

const Decide: React.FC<{ report: AdminReportDetail; onDone: (report: AdminReport | null) => void }> = ({ report, onDone }) => {
  const { role } = useStaff();
  const { busy, error, run } = useAction();
  const [picked, setPicked] = useState<'ban' | 'mute' | null>(null);
  const [asking, setAsking] = useState<'forever' | 'rename' | 'warn' | null>(null);
  const [name, setName] = useState('');
  const [words, setWords] = useState('');

  const send = async (decision: AdminDecision) => {
    const answer = await api<Saved>('POST', `/admin/reports/${encodeURIComponent(report.id)}/decide`, decision);
    if (!answer.ok && answer.code === 'ALREADY_DONE') onDone(null);
    return answer;
  };
  const decide = async (decision: AdminDecision) => {
    const answer = await run(send(decision));
    if (answer) onDone(answer.report);
  };
  const boxed = { onDone: (answer: unknown) => onDone((answer as Saved).report), onClose: () => setAsking(null) };
  const terms = TERMS.filter(([, ms]) => role !== 'moderator' || ms <= MODERATOR_LONGEST_MS);
  const face = '!px-1';

  return (
    <div className="adm-decide adm-card p-3 flex flex-col gap-3" data-testid="admin-decide">
      <Problem error={error} />
      {picked ? (
        <div
          role="group"
          aria-label={picked === 'ban' ? t('إيقاف') : t('منع كتابة')}
          className="grid gap-2 grid-flow-col auto-cols-fr"
        >
          {terms.map(([label, ms]) => (
            <Button
              key={label}
              kind="main"
              className={face}
              disabled={busy}
              onClick={() => (picked === 'ban' && ms === FOREVER ? setAsking('forever') : void decide({ action: picked, until: untilOf(ms) }))}
            >
              {t(label)}
            </Button>
          ))}
          <Button className={face} disabled={busy} onClick={() => setPicked(null)}>{t('رجوع')}</Button>
        </div>
      ) : (
        <div className="grid gap-2 grid-cols-6 sm:grid-cols-5 [&>*]:col-span-2 [&>:nth-child(-n+2)]:col-span-3 sm:[&>:nth-child(n)]:col-span-1">
          <Button kind="main" className={face} disabled={busy} data-testid="admin-decide-nothing" onClick={() => void decide({ action: 'nothing' })}>
            {t('ما فيه شيء')}
          </Button>
          {report.about.name && (
            <>
              <Button className={face} disabled={busy} data-testid="admin-decide-warn" onClick={() => setAsking('warn')}>{t('إنذار')}</Button>
              <Button className={face} disabled={busy} data-testid="admin-decide-mute" onClick={() => setPicked('mute')}>{t('منع كتابة')}</Button>
              <Button className={face} disabled={busy} data-testid="admin-decide-ban" onClick={() => setPicked('ban')}>{t('إيقاف')}</Button>
              <Button className={face} disabled={busy} data-testid="admin-decide-rename" onClick={() => setAsking('rename')}>{t('غيّر الاسم')}</Button>
            </>
          )}
        </div>
      )}
      {asking === 'forever' && (
        <BanForGood name={report.about.name} request={() => send({ action: 'ban', until: FOREVER })} {...boxed} />
      )}
      {asking === 'warn' && (
        <ConfirmBox
          title={t('إنذار إلى {0}', nameIn(report.about.name))}
          verb={t('أرسله')}
          disabled={!words.trim()}
          request={() => send({ action: 'warn', text: words.trim() })}
          {...boxed}
        >
          <ReadyReplies onPick={setWords} />
          <Field label={t('الرسالة')} hint={t('يشوفها اللاعب، وينحسب عليه 90 يوم.')} lines={2} maxLength={300} value={words} onChange={setWords} />
        </ConfirmBox>
      )}
      {asking === 'rename' && (
        <ConfirmBox
          title={t('تغيير اسم {0}؟', nameIn(report.about.name))}
          verb={t('غيّره')}
          disabled={!name.trim()}
          request={() => send({ action: 'rename', name: name.trim() })}
          {...boxed}
        >
          <Field label={t('الاسم الجديد')} maxLength={24} autoComplete="off" value={name} onChange={setName} />
          <p>{t('يشوفه الكل بالاسم الجديد، ويتسكّر البلاغ.')}</p>
        </ConfirmBox>
      )}
    </div>
  );
};

const Decided: React.FC<{ decision: ReportDecision; onUndo: () => Promise<unknown> }> = ({ decision, onUndo }) => {
  const [busy, setBusy] = useState(false);
  return (
    <Card title={t('القرار')} testId="admin-decided">
      <div className="leading-snug">
        <div className="text-base font-bold">
          {t(RESULTS[decision.action])} {decision.until ? endOf(decision.until) : ''}
        </div>
        <div className={QUIET}>{nameIn(decision.by)} · {dayAndTime(decision.at)}</div>
      </div>
      {decision.canUndo && (
        <Button
          busy={busy}
          className="self-start"
          onClick={async () => {
            setBusy(true);
            await onUndo();
            setBusy(false);
          }}
        >
          {t('تراجع')}
        </Button>
      )}
    </Card>
  );
};

const Evidence: React.FC<{ report: AdminReportDetail }> = ({ report }) => {
  const { about, by, said, player, earlier, log } = report;
  return (
    <>
      <Card testId="admin-report-detail">
        <div className="flex items-start justify-between gap-3">
          <Person person={about}>
            <span className="text-sm font-bold text-[#f0c662]">{t(REASONS[report.reason])}</span>
          </Person>
          {player.role && <RoleMark role={player.role} />}
        </div>
        <div>
          <h2 className={`${QUIET} mb-1.5`}>{t('آخر كلامه')}</h2>
          {said.length === 0 ? (
            <p className="text-base font-bold">{t('ما كتب شيء')}</p>
          ) : (
            <ul className="rounded-xl bg-[var(--night-900)] px-3.5 py-2.5 text-base font-semibold break-words flex flex-col gap-1">
              {said.map((line, i) => <li key={i} dir="auto">{line}</li>)}
            </ul>
          )}
        </div>
        <Facts
          facts={[
            [t('الجلسة'), t(KIND_NAMES[report.table])],
            [t('وقت البلاغ'), t('قبل {0}', span(Date.now() - report.at))],
            [t('عمر الحساب'), player.createdAt > 0 && span(Date.now() - player.createdAt)],
            [t('الحساب'), player.guest ? t('ضيف') : t('عنده حساب')],
            [t('لعب'), count(player.stats.played, 'match')],
            [t('إنذارات'), player.warnings?.length ? t('{0} من {1}', player.warnings.length, WARNINGS_FULL) : undefined],
            [t('موقوف'), running(player.bannedUntil)],
            [t('ممنوع من الكتابة'), running(player.mutedUntil)],
            [t('اللي بلّغ'), by && <Person person={by} small />],
          ]}
        />
        {report.game && <Button href={href('games', `past-${report.game}`)} className="self-start">{t('افتح الصكة')}</Button>}
      </Card>
      <div className="grid gap-4 xl:grid-cols-2 items-start">
        <Card title={t('بلاغات قبل')}><EarlierReports reports={earlier} /></Card>
        <Card title={t('وش صار معه')}>
          {log.length > 0 ? <LogLines lines={log} /> : <p className={QUIET}>{t('ما صار شيء للحين')}</p>}
        </Card>
      </div>
    </>
  );
};

/** Opens it again, wherever the page is by now. */
async function takeBack(id: string): Promise<void> {
  const answer = await api<Saved>('POST', `/admin/reports/${encodeURIComponent(id)}/undo`);
  if (!answer.ok) return showDone(explain(answer));
  showDone(t('رجع البلاغ مفتوح'));
  void loadReports();
  if (window.location.hash === href('reports', id)) window.dispatchEvent(new Event(REOPENED));
  else go('reports', id);
}
const REOPENED = 'admin-report-reopened';

const Detail: React.FC<{ id: string }> = ({ id }) => {
  const { role, id: me } = useStaff();
  const { data, error, reload } = useApi<{ report: AdminReportDetail }>(`/admin/reports/${encodeURIComponent(id)}`);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    const again = () => void reload();
    window.addEventListener(REOPENED, again);
    return () => {
      here.current = false;
      window.removeEventListener(REOPENED, again);
    };
  }, [reload]);

  if (!data) {
    if (error?.code === 'NOT_FOUND') return <div className="adm-card"><Empty>{t('هذا البلاغ مو موجود، أو مو لك')}</Empty></div>;
    return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />;
  }
  const { report } = data;

  const done = async (decided: AdminReport | null) => {
    if (decided?.decision) showUndo(doneText(decided.about.name, decided.decision), () => takeBack(id));
    else showDone(t('غيرك قرر في هذا البلاغ قبلك'));
    const next = await nextAfter(id);
    if (here.current) go('reports', next);
  };

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <Problem error={error} />
      {report.decision && <Decided decision={report.decision} onUndo={() => takeBack(id)} />}
      <Evidence report={report} />
      {!report.decision &&
        (report.about.id !== me && isBelow(report.player.role, role) ? (
          <Decide report={report} onDone={(decided) => void done(decided)} />
        ) : (
          <p className="adm-card px-4 py-3 text-sm font-bold">{t('هذا من الإدارة، ما تقدر تقرر عليه')}</p>
        ))}
    </div>
  );
};

const Report: React.FC<{ id?: string }> = ({ id = '' }) => (
  <Page title={t('بلاغ')} back={href('reports')}>
    <div className={SPLIT}>
      <div className="hidden lg:block"><ReportList id={id} /></div>
      <Detail id={id} />
    </div>
  </Page>
);
export default Report;
