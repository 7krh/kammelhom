import React from 'react';
import { Check, TriangleAlert } from 'lucide-react';
import type { AdminHealth } from '@kammelhom/engine';
import { useApi } from '../../online/api';
import { count, span } from '../../online/text';
import { t } from '../../i18n';
import { useLive } from '../live';
import { DevSwitch } from './DevSwitch';
import { GameSwitch } from './GameSwitch';
import { PlayerProblems, ServerErrors } from './Problems';
import { Restart } from './Restart';
import { Card, Failed, Loading, Page, QUIET, Row, Tile, useEvery, useStaff } from '../ui';

const answered = (ms: number | null) => (ms === null ? t('ما ردّت') : <bdi dir="ltr">{Math.round(ms)} ms</bdi>);

const Health: React.FC = () => {
  const { data, error, reload } = useApi<AdminHealth>('/admin/health');
  const { can, site } = useStaff();
  const { counts, offline } = useLive();
  useEvery(20_000, reload);
  const well = data && !offline && data.servers.length > 0 && data.silent === 0 && data.databaseMs !== null && data.sharedMs !== null; // left out by Lambda, which cannot reach it
  return (
    <Page title={t('السيرفرات')} onRefresh={reload}>
      {can('devSite') && site === 'real' && <DevSwitch />}
      {can('restart') && site === 'dev' && <GameSwitch />}
      {can('restart') && !(site === 'dev' && offline) && <Restart />}
      {error && <Failed error={error} onRetry={() => void reload()} />}
      {!data && !error && <Loading />}
      {data && (
        <>
          <p role="status" className="adm-card px-4 py-3 flex items-center gap-2.5 text-base font-bold">
            {well ? <Check className="w-5 h-5 shrink-0" /> : <TriangleAlert className="w-5 h-5 shrink-0 text-[#f0c662]" />}
            {well ? t('كل شيء شغّال') : t('فيه شيء ما يرد')}
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
            <Tile label={t('قاعدة البيانات')} value={answered(data.databaseMs)} />
            {data.sharedMs !== undefined && <Tile label={t('الذاكرة المشتركة')} value={answered(data.sharedMs)} />}
            <Tile label={t('ينتظرون تنافسي')} value={(counts?.waiting ?? data.queues).ranked} />
            <Tile label={t('ينتظرون لعب سريع')} value={(counts?.waiting ?? data.queues).quick} />
            <Tile label={t('مشاكل ما وصلت GitHub')} value={data.waitingProblems} />
          </div>
          <Card title={t('السيرفرات الشغالة')}>
            {data.silent > 0 && <p className="text-sm font-bold text-[#f0c662]">{t('سيرفرات ما ردّت: {0}', data.silent)}</p>}
            <ul className="flex flex-col gap-2">
              {data.servers.map((s) => (
                <li key={s.id}>
                  <Row className="flex-wrap justify-between">
                    <span className="min-w-0 leading-snug">
                      <bdi dir="ltr" className="block font-bold break-all">{s.id}</bdi>
                      <span className={QUIET}>
                        {t('النسخة')} <bdi dir="ltr" className="break-all">{s.release}</bdi> · {t('شغّال من {0}', span(Date.now() - s.startedAt))}
                      </span>
                    </span>
                    <span className="text-sm font-bold">
                      {count(s.people, 'player')} · {t('جلسات: {0}', s.tables)}
                    </span>
                  </Row>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
      {(data || error) && (
        <div className="grid lg:grid-cols-2 gap-3 lg:gap-4 items-start">
          <ServerErrors />
          <PlayerProblems />
        </div>
      )}
    </Page>
  );
};
export default Health;
