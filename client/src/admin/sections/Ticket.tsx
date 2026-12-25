import React, { useEffect, useState } from 'react';
import type { AdminTicketDetail } from '@kammelhom/engine';
import { api, useApi, type Answer } from '../../online/api';
import { count, dayAndTime, playerName, span } from '../../online/text';
import { t, toEnglish } from '../../i18n';
import {
  Button, Card, ConfirmBox, Empty, Failed, Field, Loading, Page, Person, Problem, QUIET, RoleMark, showDone, useAction, useStaff,
} from '../ui';
import { go, href } from '../route';
import { METHOD_NAMES } from '../../components/account/SignIn';
import { SPLIT } from './Reports';
import { Facts, running } from './Report';
import { ReadyReplies } from './ReadyReplies';
import { TICKET_KINDS, TicketList } from './Support';
import '../english/sections';
import '../../styles/social.css';

/** Written to the player, so in the language they play in. */
const REPLIES = [
  'شكراً لك، صلحناها. حدّث الصفحة وجرّب.',
  'شكراً لك، شفنا المشكلة ونشتغل عليها.',
  'شكراً على الاقتراح، بنفكر فيه.',
  'ما قدرنا نشوف نفس المشكلة. وش كنت تسوي قبلها بالضبط؟',
  'ما نقدر نتأكد أن الحساب لك من هنا. ادخله بطريقة الدخول اللي سويته فيها، أو من «نسيت كلمة المرور».',
  'تقدر تحذف حسابك بنفسك: الإعدادات، بعدها الحساب، وتحت «حذف الحساب».',
] as const;

type Saved = { ticket: AdminTicketDetail };
const draftKey = (id: string) => `kammelhom_answer_${id}`;

const Conversation: React.FC<{ ticket: AdminTicketDetail }> = ({ ticket }) => (
  <Card testId="admin-ticket-detail">
    <div className="flex items-start justify-between gap-3">
      <Person person={ticket.by}>
        <span className="text-sm font-bold text-[#f0c662]">{t(TICKET_KINDS[ticket.kind])}</span>
      </Person>
      {ticket.player?.role && <RoleMark role={ticket.player.role} />}
    </div>
    {ticket.lines.map((line) => (
      <div key={line.at} className="chat-group" data-mine={line.staff !== undefined}>
        <div className="min-w-0 flex flex-col gap-0.5">
          <p dir="auto" className="chat-line text-base font-semibold whitespace-pre-wrap">{line.text}</p>
          <span className={QUIET}>{line.staff !== undefined && <><bdi>{playerName(line.staff)}</bdi> · </>}{dayAndTime(line.at)}</span>
        </div>
      </div>
    ))}
  </Card>
);

const Answering: React.FC<{ ticket: AdminTicketDetail; act: (what: string, body?: object) => Promise<Saved | null>; busy: boolean }> = ({ ticket, act, busy }) => {
  const { id, waiting, details } = ticket;
  // Signing in again leaves the page, and the text must survive that
  const [text, setText] = useState(() => sessionStorage.getItem(draftKey(id)) ?? '');
  const write = (next: string) => {
    setText(next);
    if (next) sessionStorage.setItem(draftKey(id), next);
    else sessionStorage.removeItem(draftKey(id));
  };
  const replies = REPLIES.map((r) => (details.language === 'en' ? (toEnglish(r) ?? r) : r));
  return (
    <Card title={t('ردك')}>
      <ReadyReplies replies={replies} onPick={(r) => write(text.trim() ? `${text.trimEnd()}\n${r}` : r)} />
      <Field label={t('يشوفه اللاعب باسم فريق كمّلهم')} lines={5} maxLength={2000} value={text} onChange={write} />
      <div className="grid grid-cols-2 gap-2.5">
        <Button
          kind="main"
          data-testid="admin-ticket-answer"
          disabled={busy || !text.trim()}
          onClick={async () => {
            if (!(await act('answer', { text: text.trim() }))) return;
            sessionStorage.removeItem(draftKey(id));
            showDone(t('انرسل ردك'));
            go('support');
          }}
        >
          {t('أرسل الرد')}
        </Button>
        {waiting ? (
          <Button
            data-testid="admin-ticket-close"
            disabled={busy}
            onClick={async () => {
              if (!(await act('close'))) return;
              showDone(t('تقفلت الرسالة'));
              go('support');
            }}
          >
            {t('اقفلها بدون رد')}
          </Button>
        ) : (
          <Button data-testid="admin-ticket-reopen" disabled={busy} onClick={() => void act('reopen')}>{t('افتحها من جديد')}</Button>
        )}
      </div>
    </Card>
  );
};

const About: React.FC<{ ticket: AdminTicketDetail }> = ({ ticket: { player, guest, details, leaving } }) => (
  <Card title={t('عنه')}>
    {guest && (
      <p className="text-base font-bold text-[#f0c662] leading-snug">
        {t('ضيف، وما ثبت أن له حساب ثاني. لا تأكد له أن الحساب موجود، ولا تعطيه أي دخول.')}
      </p>
    )}
    {leaving && <p className="text-base font-bold text-[#f0c662]">{t('طلب حذف حسابه، وما يقدر يشوف ردك إلا إذا رجع.')}</p>}
    {!player && <p className="text-base font-bold">{t('حسابه مو موجود، فما يوصله ردك.')}</p>}
    <Facts
      facts={[
        [t('طرق الدخول'), player && !guest && player.methods.map((m) => t(METHOD_NAMES[m])).join(' · ')],
        [t('عمر الحساب'), player && player.createdAt > 0 && span(Date.now() - player.createdAt)],
        [t('لعب'), player && count(player.stats.played, 'match')],
        [t('موقوف'), player && running(player.bannedUntil)],
        [t('ممنوع من الكتابة'), player && running(player.mutedUntil)],
      ]}
    />
    <p className={QUIET}>
      {t('كتبها من')} <bdi dir="ltr">{[details.device, details.screen, details.version].filter(Boolean).join(' · ')}</bdi>
    </p>
  </Card>
);

const Notes: React.FC<{ ticket: AdminTicketDetail; act: (what: string, body?: object) => Promise<Saved | null>; busy: boolean }> = ({ ticket, act, busy }) => {
  const [text, setText] = useState('');
  return (
    <Card title={t('ملاحظات الفريق')}>
      {ticket.notes.map((n) => (
        <div key={n.at} className="leading-snug">
          <p dir="auto" className="text-base font-semibold whitespace-pre-wrap break-words">{n.text}</p>
          <span className={QUIET}><bdi>{playerName(n.by)}</bdi> · {dayAndTime(n.at)}</span>
        </div>
      ))}
      <Field label={t('ملاحظة ما يشوفها اللاعب')} lines={2} maxLength={1000} value={text} onChange={setText} />
      <Button className="self-start" data-testid="admin-ticket-note" disabled={busy || !text.trim()} onClick={async () => (await act('note', { text: text.trim() })) && setText('')}>
        {t('حفظ')}
      </Button>
    </Card>
  );
};

const Publish: React.FC<{ ticket: AdminTicketDetail; send: (text: string) => Promise<Answer<Saved>>; onDone: (saved: Saved) => void }> = ({ ticket, send, onDone }) => {
  const [text, setText] = useState<string | null>(null);
  if (ticket.kind === 'account') return null;
  if (ticket.published) {
    return (
      <Card title="GitHub">
        {ticket.issue ? (
          <a href={ticket.issue} target="_blank" rel="noreferrer" className="adm-link text-base font-bold">{t('شفها على GitHub')}</a>
        ) : (
          <p className={QUIET}>{t('انرسلت، ويطلع رابطها بعد شوي.')}</p>
        )}
      </Card>
    );
  }
  return (
    <>
      <Button className="self-start" data-testid="admin-ticket-publish" onClick={() => setText('')}>{t('انشرها على GitHub')}</Button>
      {text !== null && (
        <ConfirmBox
          title={t('نشر على GitHub')}
          verb={t('انشرها')}
          disabled={!text.trim()}
          request={() => send(text.trim())}
          onDone={(saved) => {
            setText(null);
            onDone(saved);
          }}
          onClose={() => setText(null)}
        >
          <p>{t('يشوفها أي أحد، وما ينعرف مين كتبها. اكتبها بكلامك وبدون أسماء، ومعها نوع الجهاز والنسخة.')}</p>
          <Field label={t('المشكلة أو الاقتراح')} hint={t('أول سطر يصير العنوان.')} lines={5} maxLength={2000} value={text} onChange={setText} />
        </ConfirmBox>
      )}
    </>
  );
};

const Detail: React.FC<{ id: string }> = ({ id }) => {
  const { can } = useStaff();
  const path = `/admin/support/${encodeURIComponent(id)}`;
  const { data, error, reload } = useApi<Saved>(path);
  /** Newer than `data`, from the last action. */
  const [saved, setSaved] = useState<AdminTicketDetail | null>(null);
  const { busy, error: failed, run } = useAction();
  useEffect(() => setSaved(null), [data]);

  if (!data) {
    if (error?.code === 'NOT_FOUND') return <div className="adm-card"><Empty>{t('هذي الرسالة مو موجودة، أو مو لك')}</Empty></div>;
    return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />;
  }
  const ticket = saved ?? data.ticket;
  const send = async (what: string, body: object = {}): Promise<Answer<Saved>> => {
    const answer = await api<Saved>('POST', `${path}/${what}`, { ...body, v: ticket.v });
    if (answer.ok) setSaved(answer.ticket);
    else if (answer.code === 'ALREADY_DONE') void reload();
    return answer;
  };
  const act = (what: string, body?: object) => run(send(what, body));
  const changed = failed?.code === 'ALREADY_DONE';
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <Conversation ticket={ticket} />
      {changed && <p role="alert" className="adm-card px-4 py-3 text-sm font-bold text-[#f0c662]">{t('تغيّرت الرسالة وأنت هنا. شفها، وبعدها كمّل.')}</p>}
      {!changed && <Problem error={failed ?? error} />}
      <Answering ticket={ticket} act={act} busy={busy} />
      <div className="grid gap-4 xl:grid-cols-2 items-start">
        <About ticket={ticket} />
        <Notes ticket={ticket} act={act} busy={busy} />
      </div>
      {can('settings') && <Publish ticket={ticket} send={(text) => send('publish', { text })} onDone={() => showDone(t('انرسلت لـ GitHub'))} />}
    </div>
  );
};

const Ticket: React.FC<{ id?: string }> = ({ id = '' }) => (
  <Page title={t('رسالة دعم')} back={href('support')}>
    <div className={SPLIT}>
      <div className="hidden lg:block"><TicketList id={id} /></div>
      <Detail key={id} id={id} />
    </div>
  </Page>
);
export default Ticket;
