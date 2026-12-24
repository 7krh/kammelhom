import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { AdminPerson, AdminPlayers } from '@kammelhom/engine';
import { api } from '../../online/api';
import { playerName } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, Field, QUIET } from '../ui';

/** Picks one player by typing part of the name. */
export const PlayerPicker: React.FC<{
  label: string;
  value: AdminPerson | null;
  onChange: (person: AdminPerson | null) => void;
  testId?: string;
}> = ({ label, value, onChange, testId }) => {
  const [text, setText] = useState('');
  const [found, setFound] = useState<AdminPerson[] | null>(null);
  const asked = text.trim();
  useEffect(() => {
    setFound(null);
    if (!asked) return;
    let isOld = false;
    const id = window.setTimeout(async () => {
      const answer = await api<AdminPlayers>('GET', `/admin/players?name=${encodeURIComponent(asked)}`);
      if (!isOld) setFound(answer.ok ? answer.players.slice(0, 6) : []);
    }, 300);
    return () => {
      isOld = true;
      window.clearTimeout(id);
    };
  }, [asked]);

  if (value) {
    const name = playerName(value.name);
    return (
      <div className="flex flex-col gap-1.5 min-w-0">
        <span className="text-sm font-bold text-[#d9c7a4]">{label}</span>
        <span className="online-row rounded-xl h-12 ps-3 flex items-center gap-2.5 text-base font-bold">
          <Avatar name={name} url={value.avatarUrl} className="w-7 h-7 text-sm" />
          <bdi className="flex-1 min-w-0 truncate">{name}</bdi>
          <button
            type="button"
            aria-label={t('إزالة {0}', name)}
            onClick={() => onChange(null)}
            className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 min-w-0">
      <Field label={label} type="search" autoComplete="off" maxLength={40} data-testid={testId} value={text} onChange={setText} />
      {found?.length === 0 && <span className={QUIET}>{t('ما لقينا أحد بهذا الاسم')}</span>}
      {found?.map((p) => (
        <button
          key={p.id}
          type="button"
          data-testid="admin-picked"
          onClick={() => {
            setText('');
            onChange({ id: p.id, name: p.name, avatarUrl: p.avatarUrl });
          }}
          className="adm-press online-row rounded-xl min-h-11 px-3 py-1.5 flex items-center gap-2.5 text-start text-sm font-bold cursor-pointer"
        >
          <Avatar name={playerName(p.name)} url={p.avatarUrl} className="w-7 h-7 text-sm" />
          <bdi className="truncate">{playerName(p.name)}</bdi>
        </button>
      ))}
    </div>
  );
};
