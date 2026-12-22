import React, { useState } from 'react';
import type { NewSeason, Season } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { day } from '../../online/text';
import { t } from '../../i18n';
import { LobbyDialog } from '../lobby/LobbyParts';
import { DAY, DateField, Empty, Failed, LABEL, Loading, Problem, dateToMs, useAction } from '../lobby/OnlineParts';

const SeasonForm: React.FC<{ season: Season | null; after: number; onDone: () => void; onBack: () => void }> = ({
  season,
  after,
  onDone,
  onBack,
}) => {
  const [name, setName] = useState(season?.name ?? '');
  const [startsAt, setStartsAt] = useState(season?.startsAt ?? after);
  const [endsAt, setEndsAt] = useState(season?.endsAt ?? after + 90 * DAY);
  const [test, setTest] = useState(season?.test ?? false);
  const { busy, error, run } = useAction();
  const body: NewSeason = { name: name.trim(), startsAt, endsAt, test };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const request = season ? api('PATCH', `/admin/seasons/${season.id}`, body) : api('POST', '/admin/seasons', body);
        if (await run(request)) onDone();
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>{t('اسم الموسم')}</span>
        <input
          required
          data-testid="season-name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="lobby-field select-text h-12 rounded-xl px-3.5 text-base font-bold"
        />
      </label>
      <div className="grid grid-cols-2 gap-2.5">
        <DateField label={t('يبدأ')} value={startsAt} onChange={(d) => setStartsAt(dateToMs(d))} />
        <DateField label={t('ينتهي')} value={endsAt} min={startsAt} onChange={(d) => setEndsAt(dateToMs(d, true))} />
      </div>
      <label className="min-h-11 flex items-center gap-3 text-base font-bold cursor-pointer">
        <input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} className="w-5 h-5 accent-[#e3ac36]" />
        {t('موسم تجريبي')}
      </label>
      <Problem error={error} />
      <div className="grid grid-cols-2 gap-2.5 mb-1">
        <button type="button" onClick={onBack} className="btn-sand h-12 rounded-xl font-bold cursor-pointer">
          {t('رجوع')}
        </button>
        <button type="submit" disabled={busy || !name.trim() || endsAt <= startsAt} className="btn-go h-12 rounded-xl font-bold cursor-pointer">
          {t('حفظ')}
        </button>
      </div>
    </form>
  );
};

/** Admins only: the official seasons. */
const SeasonAdmin: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { data, error, reload } = useApi<{ seasons: Season[] }>('/ranked/seasons');
  const [editing, setEditing] = useState<Season | 'new' | null>(null);
  const seasons = [...(data?.seasons ?? [])].sort((a, b) => b.startsAt - a.startsAt);

  return (
    <LobbyDialog title={t('إدارة المواسم')} testId="season-admin-dialog" maxWidth="max-w-md" onClose={onClose}>
      {editing ? (
        <SeasonForm
          season={editing === 'new' ? null : editing}
          after={Math.max(Date.now(), seasons[0]?.endsAt ?? 0)}
          onBack={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void reload();
          }}
        />
      ) : !data ? (
        error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />
      ) : (
        <div className="flex flex-col gap-2.5">
          {seasons.length === 0 && <Empty>{t('ما فيه مواسم')}</Empty>}
          {seasons.map((s) => (
            <div key={s.id} className="online-row rounded-xl px-3.5 py-2 flex items-center gap-3">
              <span className="flex-1 min-w-0 leading-tight">
                <bdi className="block text-base font-bold truncate">{t(s.name)}</bdi>
                <span className="text-sm font-semibold text-[#d9c7a4]">
                  {t('من {0} إلى {1}', day(s.startsAt), day(s.endsAt))}
                </span>
              </span>
              <button type="button" onClick={() => setEditing(s)} className="btn-sand h-11 px-4 rounded-xl text-sm font-bold cursor-pointer">
                {t('تعديل')}
              </button>
            </div>
          ))}
          <button
            type="button"
            data-testid="season-new"
            onClick={() => setEditing('new')}
            className="btn-go h-12 mt-1 mb-1 rounded-xl font-bold cursor-pointer"
          >
            {t('موسم جديد')}
          </button>
        </div>
      )}
    </LobbyDialog>
  );
};
export default SeasonAdmin;
