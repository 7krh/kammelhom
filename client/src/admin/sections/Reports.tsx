import React, { useEffect, useSyncExternalStore } from 'react';
import type { AdminReport, PlayerReportReason } from '@kammelhom/engine';
import { api, type Failure } from '../../online/api';
import { playerName, span } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, Choice, Choices, Empty, Failed, KIND_NAMES, Loading, More, Page, Problem, QUIET, Row, useStaff } from '../ui';
import { href } from '../route';
import { OddPairsCard } from './Signs';
import '../english/sections';

export const REASONS: Record<PlayerReportReason, string> = {
  cheating: 'غش',
  bot: 'برنامج يلعب عنه',
  left: 'خرّب الصكة',
  abuse: 'إساءة',
};

// --- The list, kept while reports open and close beside it ---

interface List {
  closed: boolean;
  reason: PlayerReportReason | null;
  rows?: AdminReport[];
  next?: string;
  error?: Failure;
  loading: boolean;
}
let list: List = { closed: false, reason: null, loading: false };
let newest = 0;
const listeners = new Set<() => void>();
const change = (part: Partial<List>): void => {
  list = { ...list, ...part };
  listeners.forEach((l) => l());
};
const useList = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => list
  );

type ListPage = { reports: AdminReport[]; next?: string };
export async function loadReports(after?: string): Promise<void> {
  const mine = ++newest;
  change({ loading: true, error: undefined });
  const rows: AdminReport[] = [];
  let next = after;
  // The server leaves out reports this person may not judge, so a page can be empty
  for (let i = 0; i < 5; i++) {
    const query = new URLSearchParams({ ...(list.closed && { closed: '1' }), ...(next && { after: next }) });
    const answer = await api<ListPage>('GET', `/admin/reports?${query}`);
    if (mine !== newest) return;
    if (!answer.ok) return change({ loading: false, error: answer });
    rows.push(...answer.reports);
    next = answer.next;
    if (rows.length > 0 || !next) break;
  }
  change({ loading: false, rows: after ? [...(list.rows ?? []), ...rows] : rows, next });
}

const show = (part: Pick<List, 'closed'>) => {
  change({ ...part, rows: undefined, next: undefined });
  void loadReports();
};

const matching = () => (list.rows ?? []).filter((r) => !list.reason || r.reason === list.reason);

/** Takes a decided report out of the open ones. Returns the one to look at next, if there is any. */
export async function nextAfter(id: string): Promise<string | undefined> {
  if (list.closed) return undefined;
  const before = matching();
  const at = before.findIndex((r) => r.id === id);
  const following = before[at + 1] ?? before.find((r) => r.id !== id);
  change({ rows: list.rows?.filter((r) => r.id !== id) });
  if (following) return following.id;
  await loadReports();
  return matching().find((r) => r.id !== id)?.id;
}

/** `id`: the open one. */
export const ReportList: React.FC<{ id?: string }> = ({ id }) => {
  const { closed, reason, rows, next, error, loading } = useList();
  useEffect(() => {
    // Beside a report the list stays as it is
    if (!list.rows || id === undefined) void loadReports();
  }, [id]);
  const shown = rows && matching();
  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="adm-card p-3 flex flex-col gap-3">
        <div className="lobby-tabs">
          <Choice selected={!closed} data-testid="admin-reports-open" onClick={() => show({ closed: false })}>{t('تنتظر قرار')}</Choice>
          <Choice selected={closed} data-testid="admin-reports-closed" onClick={() => show({ closed: true })}>{t('خلصت')}</Choice>
        </div>
        <Choices
          label={t('السبب')}
          className="grid-cols-2 sm:grid-cols-5 lg:grid-cols-2"
          options={[['all', t('الكل')], ...(Object.keys(REASONS) as PlayerReportReason[]).map((r) => [r, t(REASONS[r])] as const)]}
          value={reason ?? 'all'}
          onChange={(r) => change({ reason: r === 'all' ? null : r })}
        />
      </div>
      {!shown ? (
        error ? <Failed error={error} onRetry={() => void loadReports()} /> : <Loading />
      ) : (
        <div className="adm-card p-2.5 flex flex-col gap-2">
          {shown.length === 0 && <Empty>{next ? t('ما طلع شيء للحين، شف المزيد') : t('ما فيه بلاغات')}</Empty>}
          {shown.map((r) => (
            <Row key={r.id} testId="admin-report" href={href('reports', r.id)} className={r.id === id ? '!bg-[var(--night-400)]' : ''}>
              <Avatar name={playerName(r.about.name)} url={r.about.avatarUrl} />
              <span className="flex-1 min-w-0 leading-snug">
                <bdi className="block text-base font-bold truncate">{playerName(r.about.name)}</bdi>
                <span className="block text-sm font-bold text-[#f0c662]">{t(REASONS[r.reason])}</span>
                <span className={`${QUIET} block`}>
                  {t(KIND_NAMES[r.table])} · {t('قبل {0}', span(Date.now() - r.at))}
                </span>
              </span>
              {r.id === id && <span className="sr-only">{t('مفتوح الحين')}</span>}
            </Row>
          ))}
          <Problem error={error} />
          <More next={next} loading={loading} load={(after) => loadReports(String(after))} />
        </div>
      )}
    </div>
  );
};

export const SPLIT = 'grid gap-4 lg:grid-cols-[minmax(290px,2fr)_5fr] items-start';

const OddPairs: React.FC = () => (useStaff().can('players') ? <OddPairsCard /> : null);

const Reports: React.FC = () => (
  <Page title={t('البلاغات')} onRefresh={() => loadReports()}>
    <OddPairs />
    <div className={SPLIT}>
      <ReportList />
      <div className="adm-card hidden lg:block"><Empty>{t('اختر بلاغ عشان تشوفه هنا')}</Empty></div>
    </div>
  </Page>
);
export default Reports;
