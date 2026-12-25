import React, { useState } from 'react';
import type { AdminTicket, TicketKind } from '@kammelhom/engine';
import { usePages } from '../../online/api';
import { playerName, span } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, Choice, Empty, Failed, Loading, More, Page, Problem, QUIET, Row } from '../ui';
import { href } from '../route';
import { SPLIT } from './Reports';
import '../english/sections';

export const TICKET_KINDS: Record<TicketKind, string> = { bug: 'مشكلة', idea: 'اقتراح', account: 'حساب' };

const ticketsOf = (page: { tickets: AdminTicket[] }) => page.tickets;

/** `id`: the open one. */
export const TicketList: React.FC<{ id?: string }> = ({ id }) => {
  const [closed, setClosed] = useState(false);
  const { rows, next, error, loading, load } = usePages<{ tickets: AdminTicket[]; next?: string }, AdminTicket>(
    `/admin/support${closed ? '?closed=1' : ''}`,
    ticketsOf
  );
  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="adm-card p-3">
        <div className="lobby-tabs">
          <Choice selected={!closed} data-testid="admin-support-open" onClick={() => setClosed(false)}>{t('تنتظر رد')}</Choice>
          <Choice selected={closed} data-testid="admin-support-closed" onClick={() => setClosed(true)}>{t('خلصت')}</Choice>
        </div>
      </div>
      {!rows ? (
        error ? <Failed error={error} onRetry={() => void load()} /> : <Loading />
      ) : (
        <div className="adm-card p-2.5 flex flex-col gap-2">
          {rows.length === 0 && <Empty>{next ? t('ما طلع شيء للحين، شف المزيد') : t('ما فيه رسايل')}</Empty>}
          {rows.map((r) => (
            <Row key={r.id} testId="admin-ticket" href={href('support', r.id)} className={r.id === id ? '!bg-[var(--night-400)]' : ''}>
              <Avatar name={playerName(r.by.name)} url={r.by.avatarUrl} />
              <span className="flex-1 min-w-0 leading-snug">
                <span dir="auto" className="block text-base font-bold truncate">{r.text}</span>
                <span className="block text-sm font-bold text-[#f0c662]">{t(TICKET_KINDS[r.kind])}</span>
                <span className={`${QUIET} block`}>
                  <bdi>{playerName(r.by.name)}</bdi>{r.guest && ` (${t('ضيف')})`} · {t('قبل {0}', span(Date.now() - r.at))}
                </span>
              </span>
              {r.id === id && <span className="sr-only">{t('مفتوح الحين')}</span>}
            </Row>
          ))}
          <Problem error={error} />
          <More next={next} loading={loading} load={load} />
        </div>
      )}
    </div>
  );
};

const Support: React.FC = () => {
  const [round, setRound] = useState(0);
  return (
    <Page title={t('الدعم')} onRefresh={() => setRound((n) => n + 1)}>
      <div className={SPLIT}>
        <TicketList key={round} />
        <div className="adm-card hidden lg:block"><Empty>{t('اختر رسالة عشان تشوفها هنا')}</Empty></div>
      </div>
    </Page>
  );
};
export default Support;
