import React from 'react';
import type { SentProblem, ServerError } from '@kammelhom/engine';
import { api, useApi, usePages } from '../../online/api';
import { dayAndTime } from '../../online/text';
import { t } from '../../i18n';
import { Button, Card, Failed, Loading, More, Problem, QUIET, useAction } from '../ui';
import '../english/sections';

const KINDS: Record<SentProblem['kind'], string> = { bug: 'مشكلة', idea: 'اقتراح', crash: 'اللعبة وقفت' };
const CODE = 'mt-1.5 rounded-lg bg-[var(--night-900)] px-3 py-2 text-xs font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto';
const problemsOf = (page: { problems: SentProblem[] }) => page.problems;

/** What the servers wrote to their error log. */
export const ServerErrors: React.FC = () => {
  const { data, error, reload } = useApi<{ errors: ServerError[] }>('/admin/errors');
  const { busy, error: failed, run } = useAction();
  return (
    <Card title={t('أخطاء السيرفرات')} testId="admin-errors">
      {!data && (error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading rows={2} />)}
      {data?.errors.length === 0 && <p className={QUIET}>{t('ما فيه أخطاء في آخر 14 يوم')}</p>}
      <Problem error={failed} />
      <ul className="flex flex-col gap-2">
        {data?.errors.map((e) => (
          <li key={e.id} className="online-row rounded-xl px-3.5 py-2.5 leading-snug">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-bold">{t('تكرر {0} · آخر مرة {1}', e.count, dayAndTime(e.lastAt))}</span>
              <Button disabled={busy} onClick={async () => void ((await run(api('POST', `/admin/errors/${e.id}/done`))) && (await reload()))}>{t('خلصته')}</Button>
            </div>
            <pre dir="ltr" className={CODE}>{e.text}</pre>
          </li>
        ))}
      </ul>
    </Card>
  );
};

/** What players sent with "Report or suggest", and crashes of their page. */
export const PlayerProblems: React.FC = () => {
  const { rows, next, error, loading, load } = usePages<{ problems: SentProblem[]; next?: string }, SentProblem>('/admin/problems', problemsOf);
  return (
    <Card title={t('مشاكل واقتراحات اللاعبين')} testId="admin-problems">
      {!rows && (error ? <Failed error={error} onRetry={() => void load()} /> : <Loading rows={2} />)}
      {rows?.length === 0 && <p className={QUIET}>{t('ما وصل شيء للحين')}</p>}
      <ul className="flex flex-col gap-2">
        {rows?.map((p) => (
          <li key={p.id} className="online-row rounded-xl px-3.5 py-2.5 leading-snug">
            <div className="flex items-center justify-between gap-3">
              <span className="text-base font-bold">
                {t(KINDS[p.kind])}{(p.count ?? 0) > 1 && ` × ${p.count}`}
              </span>
              {p.issue ? (
                <a href={p.issue} target="_blank" rel="noreferrer" className="adm-link text-sm font-bold">GitHub</a>
              ) : (
                <span className={QUIET}>{t('ما وصل GitHub')}</span>
              )}
            </div>
            {p.text && <p dir="auto" className="text-base font-semibold whitespace-pre-wrap break-words">{p.text}</p>}
            {p.error && <pre dir="ltr" className={CODE}>{p.error}</pre>}
            <span className={`${QUIET} block mt-1`}>{p.at > 0 && `${dayAndTime(p.at)} · `}<bdi>{p.device}</bdi></span>
          </li>
        ))}
      </ul>
      <Problem error={rows ? error : null} />
      <More next={next} loading={loading} load={load} />
    </Card>
  );
};
