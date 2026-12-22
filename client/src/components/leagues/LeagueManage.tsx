import React, { useState } from 'react';
import type { League, LeagueRow } from '@kammelhom/engine';
import { api } from '../../online/api';
import { playerName } from '../../online/text';
import { t } from '../../i18n';
import { LobbyDialog } from '../lobby/LobbyParts';
import { ConfirmDialog, DateField, LABEL, Problem, dateToMs, useAction } from '../lobby/OnlineParts';
import { MAX_LENGTH, NAME } from './LeagueForm';

interface LeagueManageProps {
  league: League;
  rows: LeagueRow[];
  onChanged: () => void;
  onDeleted: () => void;
  onClose: () => void;
}

/** The owner's tools. An ended season can only be renamed or deleted. */
export const LeagueManage: React.FC<LeagueManageProps> = ({ league, rows, onChanged, onDeleted, onClose }) => {
  const [name, setName] = useState(league.name);
  const [endsAt, setEndsAt] = useState(league.endsAt);
  const [removing, setRemoving] = useState<LeagueRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { busy, error, run } = useAction();
  const running = league.status !== 'ended';
  const clean = name.trim();
  const patch = { ...(clean !== league.name && { name: clean }), ...(endsAt !== league.endsAt && { endsAt }) };
  // Deleted players keep their line, but there is nobody left to remove
  const others = rows.filter((r) => !r.me && r.name);

  return (
    <LobbyDialog title={t('إدارة الدوري')} testId="league-manage-dialog" maxWidth="max-w-md" onClose={onClose}>
      <div className="flex flex-col gap-5">
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(api('PATCH', `/leagues/${league.id}`, patch))) onChanged();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>{t('اسم الدوري')}</span>
            <input
              required
              minLength={NAME.min}
              maxLength={NAME.max}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="lobby-field select-text h-12 rounded-xl px-3.5 text-base font-bold"
            />
          </label>
          {running && (
            <DateField
              label={t('ينتهي')}
              value={endsAt}
              min={Math.max(Date.now(), league.startsAt)}
              max={league.startsAt + MAX_LENGTH}
              onChange={(d) => setEndsAt(dateToMs(d, true))}
            />
          )}
          <Problem error={error} />
          <button
            type="submit"
            disabled={busy || clean.length < NAME.min || Object.keys(patch).length === 0}
            className="btn-go h-12 rounded-xl font-bold cursor-pointer"
          >
            {t('حفظ')}
          </button>
        </form>

        {running && others.length > 0 && (
          <section>
            <h3 className={`${LABEL} mb-1`}>{t('اللاعبين')}</h3>
            {others.map((r) => (
              <div key={r.memberId} className="min-h-12 flex items-center gap-3 border-b border-[var(--night-400)] last:border-0">
                <bdi className="flex-1 min-w-0 text-base font-bold truncate">{r.name}</bdi>
                <button
                  type="button"
                  data-testid={`remove-${r.memberId}`}
                  onClick={() => setRemoving(r)}
                  className="lobby-quiet h-11 px-3 rounded-xl text-sm font-bold cursor-pointer"
                >
                  {t('إزالة')}
                </button>
              </div>
            ))}
          </section>
        )}

        <button
          type="button"
          data-testid="league-delete"
          onClick={() => setDeleting(true)}
          className="btn-night h-12 mb-1 rounded-xl font-bold cursor-pointer"
        >
          {t('حذف الدوري')}
        </button>
      </div>

      {removing && (
        <ConfirmDialog
          title={t('إزالة {0}', playerName(removing.name))}
          confirm={t('إزالة')}
          request={() => api('DELETE', `/leagues/${league.id}/members/${removing.memberId}`)}
          onClose={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null);
            onChanged();
          }}
        >
          <p>{t('بيطلع من الترتيب، وما يقدر يرجع لهذا الدوري حتى بالكود.')}</p>
        </ConfirmDialog>
      )}
      {deleting && (
        <ConfirmDialog
          title={t('حذف الدوري')}
          confirm={t('احذف الدوري')}
          request={() => api('DELETE', `/leagues/${league.id}`)}
          onClose={() => setDeleting(false)}
          onDone={onDeleted}
        >
          <p>{t('بينحذف الترتيب والنتايج عند كل اللاعبين، وما نقدر نرجعها.')}</p>
        </ConfirmDialog>
      )}
    </LobbyDialog>
  );
};
