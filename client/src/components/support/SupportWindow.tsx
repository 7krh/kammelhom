import React, { useEffect, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { OPEN_TICKETS, TICKET_LINES, TICKET_REPLY_LETTERS, type Me, type NewTicket, type Ticket, type TicketKind } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { dayAndTime } from '../../online/text';
import { t, useLang } from '../../i18n';
import { Choice, LobbyDialog, NewDot, SUPPORT_MAIL } from '../lobby/LobbyParts';
import { Empty, Failed, LABEL, Loading, Problem, Spinner, useAction } from '../lobby/OnlineParts';
import { detailsOf } from '../report/details';
import '../../styles/social.css';

/** `account`: about the own account. `mine`: only what was sent before. */
export type SupportStart = 'write' | 'account' | 'mine';

const KINDS: [TicketKind, string][] = [['bug', 'مشكلة'], ['idea', 'اقتراح'], ['account', 'حسابي']];
const QUESTIONS: Record<TicketKind, string> = { bug: 'وش صار؟', idea: 'وش تقترح؟', account: 'وش المشكلة في حسابك؟' };
const FIELD = 'lobby-field select-text w-full rounded-xl p-3 text-base font-semibold leading-relaxed resize-none';
const SEND = 'btn-go h-12 rounded-xl text-base font-bold flex items-center justify-center gap-2 cursor-pointer';
const QUIET = 'text-sm font-semibold text-[#d9c7a4] leading-relaxed';

const stateOf = ({ waiting, unread, lines }: Ticket): string =>
  unread ? t('وصلك رد') : waiting ? t('وصلتنا، بنرد عليك') : lines.some((l) => l.staff) ? t('رددنا عليك') : t('شفناها، شكراً لك');

const Write: React.FC<{ about: TicketKind; me: Me | null; screen: string; open: number; onSent: (ticket: Ticket) => void }> = ({
  about, me, screen, open, onSent,
}) => {
  const language = useLang();
  const [kind, setKind] = useState(about);
  const [text, setText] = useState('');
  const { busy, error, setError, run } = useAction();
  if (open >= OPEN_TICKETS) return <p className="text-base font-semibold leading-relaxed">{t('عندك {0} رسايل تنتظر ردنا. إذا عندك زيادة، اكتبها في وحدة منها.', open)}</p>;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ticket: NewTicket = { kind, text: text.trim(), details: detailsOf(screen, language) };
        const sent = await run(api<{ ticket: Ticket }>('POST', '/support', ticket));
        if (sent) onSent(sent.ticket);
      }}
    >
      <div className="lobby-tabs">
        {KINDS.map(([id, name]) => (
          <Choice key={id} data-testid={`support-${id}`} selected={kind === id} onClick={() => setKind(id)}>{t(name)}</Choice>
        ))}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>{t(QUESTIONS[kind])}</span>
        <textarea
          data-testid="support-text"
          data-quiet
          dir="auto"
          required
          rows={4}
          maxLength={2000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          className={FIELD}
        />
      </label>
      <p className={QUIET}>
        {t('يشوفها فريق اللعبة بس. لا تكتب كلمة مرورك.')}
        {me?.guest && ` ${t('أنت داخل كضيف، فالرد يوصلك على هذا الجهاز بس.')}`}
        {kind === 'account' && me?.guest && (
          <> {t('تبي الرد على بريدك؟ اكتب لنا على')} <bdi className="select-all font-bold text-[#f8ebcf]">{SUPPORT_MAIL}</bdi></>
        )}
      </p>
      <Problem error={error} />
      <button type="submit" data-testid="support-send" disabled={busy || !text.trim()} className={SEND}>
        {busy && <Spinner />}
        {t('إرسال')}
      </button>
    </form>
  );
};

const List: React.FC<{ tickets: Ticket[]; onOpen: (id: string) => void }> = ({ tickets, onOpen }) => (
  <ul className="flex flex-col gap-2">
    {tickets.map((ticket) => (
      <li key={ticket.id}>
        <button
          type="button"
          data-testid="support-ticket"
          data-sound="open"
          onClick={() => onOpen(ticket.id)}
          className="online-row w-full rounded-xl px-3.5 py-2.5 flex items-center gap-3 text-start leading-snug cursor-pointer"
        >
          <span className="flex-1 min-w-0">
            <span dir="auto" className="block text-base font-bold truncate">{ticket.lines[0].text}</span>
            <span className={`text-sm font-semibold ${ticket.unread ? 'text-[#f0c662]' : 'text-[#d9c7a4]'}`}>{stateOf(ticket)}</span>
          </span>
          {ticket.unread && <NewDot />}
        </button>
      </li>
    ))}
  </ul>
);

const Conversation: React.FC<{ ticket: Ticket; onRead: () => void; onChanged: () => Promise<void> }> = ({ ticket, onRead, onChanged }) => {
  const { id, lines, waiting, unread } = ticket;
  const [text, setText] = useState('');
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (unread) void api('POST', `/support/${encodeURIComponent(id)}/read`).then(onRead);
  }, [id, unread]);
  return (
    <div className="flex flex-col gap-3" data-testid="support-conversation">
      {lines.map((line) => (
        <div key={line.at} className="chat-group" data-mine={!line.staff}>
          <div className="min-w-0 flex flex-col gap-0.5">
            {line.staff && <span className="text-sm font-bold text-[#f0c662]">{t('فريق كمّلهم')}</span>}
            <p dir="auto" className="chat-line text-base font-semibold whitespace-pre-wrap">{line.text}</p>
            <span className="text-xs font-semibold text-[#d9c7a4]">{dayAndTime(line.at)}</span>
          </div>
        </div>
      ))}
      <p role="status" className={`${QUIET} text-center`}>
        {waiting ? t('وصلتنا، بنرد عليك هنا.') : lines.length < TICKET_LINES ? t('باقي شيء؟ اكتب لنا هنا.') : null}
      </p>
      {lines.length < TICKET_LINES && (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const sent = await run(api('POST', `/support/${encodeURIComponent(id)}/reply`, { text: text.trim(), seen: lines.length }));
            if (sent) setText('');
            await onChanged();
          }}
        >
          <textarea
            data-testid="support-reply"
            data-quiet
            dir="auto"
            rows={2}
            maxLength={TICKET_REPLY_LETTERS}
            aria-label={t('ردك')}
            placeholder={t('ردك')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={FIELD}
          />
          {error?.code === 'ALREADY_DONE' ? (
            <p role="alert" className="text-sm font-bold text-[#f0c662]">{t('وصلك رد وأنت تكتب. شفه، وأرسل إذا تبي.')}</p>
          ) : (
            <Problem error={error} />
          )}
          <button type="submit" data-testid="support-reply-send" disabled={busy || !text.trim()} className={SEND}>
            {busy && <Spinner />}
            {t('إرسال')}
          </button>
        </form>
      )}
    </div>
  );
};

interface SupportWindowProps {
  start: SupportStart;
  me: Me | null;
  /** Where the player was. */
  screen: string;
  /** Goes up when the server says there is news. */
  told: number;
  onReloadMe: () => void;
  onClose: () => void;
}

/** Writes to the team, and shows what they answered. */
const SupportWindow: React.FC<SupportWindowProps> = ({ start, me, screen, told, onReloadMe, onClose }) => {
  const [view, setView] = useState<'write' | 'mine' | { id: string }>(start === 'mine' ? 'mine' : 'write');
  const { data, error, reload } = useApi<{ tickets: Ticket[] }>('/support');
  useEffect(() => {
    if (told > 0) void reload();
  }, [told, reload]);
  const tickets = data?.tickets;
  const shown = typeof view === 'object' ? tickets?.find((x) => x.id === view.id) : undefined;
  const back = shown !== undefined;

  return (
    <LobbyDialog
      title={
        <>
          {back && (
            <button
              type="button"
              data-testid="support-back"
              aria-label={t('رجوع')}
              onClick={() => setView('mine')}
              className="lobby-quiet w-11 h-11 -ms-3 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
            >
              <ArrowRight className="w-5 h-5 ltr:rotate-180" />
            </button>
          )}
          <span dir={shown && 'auto'} className="truncate">{shown ? shown.lines[0].text.split('\n')[0] : view === 'mine' ? t('رسايلك') : t('الدعم')}</span>
        </>
      }
      testId="support-window"
      maxWidth="max-w-md"
      onClose={onClose}
    >
      {shown ? (
        <Conversation key={shown.id} ticket={shown} onChanged={reload} onRead={() => { onReloadMe(); void reload(); }} />
      ) : (
        <div className="flex flex-col gap-5">
          {view === 'write' && (
            <Write
              about={start === 'account' ? 'account' : 'bug'}
              me={me}
              screen={screen}
              open={tickets?.filter((x) => x.waiting).length ?? 0}
              onSent={async (ticket) => {
                await reload();
                setView({ id: ticket.id });
              }}
            />
          )}
          {!tickets && view !== 'write' && (error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />)}
          {tickets && tickets.length > 0 && (
            <section className="flex flex-col gap-2">
              {view === 'write' && <h3 className={LABEL}>{t('رسايلك')}</h3>}
              <List tickets={tickets} onOpen={(id) => setView({ id })} />
            </section>
          )}
          {view !== 'write' && tickets?.length === 0 && <Empty>{t('ما أرسلت لنا شيء للحين')}</Empty>}
          {view !== 'write' && tickets && (
            <button type="button" data-testid="support-new" onClick={() => setView('write')} className="btn-sand h-12 rounded-xl text-base font-bold flex items-center justify-center gap-2 cursor-pointer">
              <Plus className="w-5 h-5" />
              {t('رسالة جديدة')}
            </button>
          )}
        </div>
      )}
    </LobbyDialog>
  );
};
export default SupportWindow;
