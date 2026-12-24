import React from 'react';
import type { AdminNetworks, OddPairs } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { day } from '../../online/text';
import { t, useLang } from '../../i18n';
import { Button, Card, Failed, Loading, Person, Problem, QUIET, showDone, useAction } from '../ui';

const countryName = (code: string, lang: string) => new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;

/** From where somebody plays, and who else does. A hint only: families and mobile companies share a network too. */
export const PlayerNetworks: React.FC<{ id: string }> = ({ id }) => {
  const lang = useLang();
  const { data, error, reload } = useApi<AdminNetworks>(`/admin/players/${encodeURIComponent(id)}/networks`);
  return (
    <Card title={t('الدولة والشبكة')} testId="admin-networks">
      {!data && (error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading rows={1} />)}
      {data?.networks.length === 0 && <p className={QUIET}>{t('ما فيه شيء. اللي يلعب داخل ديسكورد ما نعرف شبكته.')}</p>}
      {data && data.networks.length > 0 && (
        <>
          <ul className="flex flex-col gap-2">
            {data.networks.map((n, i) => (
              <li key={i} className="online-row rounded-xl px-3.5 py-2.5 flex flex-col gap-2 leading-snug">
                <span>
                  <span className="block text-base font-bold">{n.country ? countryName(n.country, lang) : t('دولة غير معروفة')}</span>
                  <span className={QUIET}>{t('من {0} إلى {1}', day(n.firstAt), day(n.lastAt))}</span>
                </span>
                {n.crowded ? (
                  <span className={QUIET}>{t('شبكة عليها ناس كثير، ما تعني شيء')}</span>
                ) : (
                  n.others.length > 0 && (
                    <>
                      <span className="text-sm font-bold text-[#f0c662]">{t('على نفس الشبكة')}</span>
                      {n.others.map((p) => <Person key={p.id} person={p} small />)}
                    </>
                  )
                )}
              </li>
            ))}
          </ul>
          <p className={QUIET}>{t('نفس الشبكة ممكن تكون أهل أو سكن أو شركة جوال، مو دليل لحالها. تنحذف بعد 30 يوم.')}</p>
        </>
      )}
    </Card>
  );
};

/** Two who often meet in ranked, and one of them nearly always wins. Hidden while there are none. */
export const OddPairsCard: React.FC = () => {
  const { data, reload } = useApi<OddPairs>('/admin/odd-pairs');
  const { busy, error, run } = useAction();
  if (!data || data.pairs.length === 0) return null;
  return (
    <Card title={t('ممكن متفقين على النتيجة')} testId="admin-odd-pairs">
      <p className={QUIET}>{t('يتقابلون كثير في التنافسي، وواحد منهم يفوز دايم تقريباً. شف صكاتهم قبل تقرر.')}</p>
      <ul className="grid gap-2 lg:grid-cols-2">
        {data.pairs.map((p) => (
          <li key={p.id} className="online-row rounded-xl p-3.5 flex flex-col gap-2.5">
            <Person person={p.winner} small><span className={QUIET}>{t('فاز {0} من {1}', p.wins, p.games)}</span></Person>
            <Person person={p.loser} small />
            {p.sameNetwork && <span className="adm-mark self-start" data-warn>{t('على نفس الشبكة')}</span>}
            <Button
              busy={busy}
              onClick={async () => {
                if (!(await run(api('POST', '/admin/odd-pairs/ok', { id: p.id })))) return;
                showDone(t('تمام، يبدأ عدّهم من جديد'));
                void reload();
              }}
            >
              {t('ما فيهم شيء')}
            </Button>
          </li>
        ))}
      </ul>
      <Problem error={error} />
    </Card>
  );
};
