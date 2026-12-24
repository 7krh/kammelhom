import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { NewSeason, Season } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { day, span } from '../../online/text';
import { t } from '../../i18n';
import {
  Button, Card, ConfirmBox, DAY, DateField, Empty, Failed, Field, Loading, Page, QUIET, dateToMs, showDone,
} from '../ui';
import { go, href } from '../route';
import '../english/sections';

const NEW = 'new';
const dayAndYear = (at: number) => `${day(at)} ${new Date(at).getFullYear()}`;

/** `after`: when a new season can start. */
const SeasonForm: React.FC<{ season?: Season; after: number }> = ({ season, after }) => {
  const [name, setName] = useState(season?.name ?? '');
  const [startsAt, setStartsAt] = useState(season?.startsAt ?? after);
  const [endsAt, setEndsAt] = useState(season?.endsAt ?? after + 90 * DAY);
  const [test, setTest] = useState(season?.test ?? false);
  const [asking, setAsking] = useState(false);
  const body: NewSeason = { name: name.trim(), startsAt, endsAt, test };
  return (
    <Card className="max-w-xl">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setAsking(true);
        }}
      >
        <Field label={t('اسم الموسم')} required maxLength={40} autoComplete="off" data-testid="season-name" value={name} onChange={setName} />
        <div className="grid grid-cols-2 gap-2.5">
          <DateField label={t('يبدأ')} value={startsAt} onChange={(d) => setStartsAt(dateToMs(d))} />
          <DateField label={t('ينتهي')} value={endsAt} min={startsAt} onChange={(d) => setEndsAt(dateToMs(d, true))} />
        </div>
        <label className="min-h-11 flex items-center gap-3 text-base font-bold cursor-pointer">
          <input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} className="w-5 h-5 accent-[#e3ac36]" />
          {t('موسم تجريبي')}
        </label>
        <Button type="submit" kind="main" disabled={!body.name || endsAt <= startsAt} className="min-h-12">{t('حفظ')}</Button>
      </form>
      {asking && (
        <ConfirmBox
          title={season ? t('تعديل {0}؟', t(body.name)) : t('موسم جديد باسم {0}؟', t(body.name))}
          verb={season ? t('احفظ التعديل') : t('أضف الموسم')}
          request={() => (season ? api('PATCH', `/admin/seasons/${season.id}`, body) : api('POST', '/admin/seasons', body))}
          onDone={() => {
            showDone(t('انحفظ الموسم'));
            go('seasons');
          }}
          onClose={() => setAsking(false)}
        >
          <p>
            {startsAt > Date.now()
              ? t('يبدأ {0}، وينتهي {1}.', dayAndYear(startsAt), dayAndYear(endsAt))
              : t('بدأ {0}، وينتهي {1}.', dayAndYear(startsAt), dayAndYear(endsAt))}
          </p>
          {endsAt <= Date.now() && <p className="text-[#f0c662]">{t('تاريخ النهاية راح، فالموسم ينتهي الحين.')}</p>}
        </ConfirmBox>
      )}
    </Card>
  );
};

const stateOf = ({ startsAt, endsAt }: Season): string => {
  const now = Date.now();
  if (endsAt <= now) return t('انتهى');
  return startsAt > now ? t('يبدأ بعد {0}', span(startsAt - now)) : t('باقي {0}', span(endsAt - now));
};

/** `id`: the season to change, or `new`. */
const Seasons: React.FC<{ id?: string }> = ({ id }) => {
  const { data, error, reload } = useApi<{ seasons: Season[] }>('/admin/seasons');
  const seasons = data && [...data.seasons].sort((a, b) => b.startsAt - a.startsAt);
  const picked = seasons?.find((s) => String(s.id) === id);
  const now = Date.now();

  if (id !== undefined) {
    return (
      <Page title={id === NEW ? t('موسم جديد') : t('تعديل موسم')} back={href('seasons')}>
        {!seasons ? (
          error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading rows={2} />
        ) : id === NEW || picked ? (
          <SeasonForm season={picked} after={Math.max(now, ...seasons.map((s) => s.endsAt))} />
        ) : (
          <div className="adm-card"><Empty>{t('ما لقينا هذا الموسم')}</Empty></div>
        )}
      </Page>
    );
  }
  return (
    <Page
      title={t('المواسم')}
      onRefresh={reload}
      action={<Button kind="main" href={href('seasons', NEW)} icon={<Plus className="w-4 h-4" />}>{t('موسم جديد')}</Button>}
    >
      {error && <Failed error={error} onRetry={() => void reload()} />}
      {!seasons && !error && <Loading />}
      {seasons?.length === 0 && <div className="adm-card"><Empty>{t('ما فيه مواسم')}</Empty></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        {seasons?.map((s) => (
          <Card key={s.id} testId="admin-season">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0 leading-snug">
                <h2 className="text-base font-bold truncate"><bdi>{t(s.name)}</bdi></h2>
                <div className={QUIET}>{t('من {0} إلى {1}', dayAndYear(s.startsAt), dayAndYear(s.endsAt))}</div>
                <div className="text-sm font-bold">{stateOf(s)}</div>
              </div>
              {s.startsAt <= now && s.endsAt > now && <span className="adm-mark" data-warn>{t('شغّال')}</span>}
              {s.test && <span className="adm-mark">{t('تجريبي')}</span>}
            </div>
            <Button href={href('seasons', String(s.id))} className="mt-auto">{t('تعديل')}</Button>
          </Card>
        ))}
      </div>
    </Page>
  );
};
export default Seasons;
