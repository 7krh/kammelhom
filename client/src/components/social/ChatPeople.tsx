import type { Seat, SeatPlayer } from '@kammelhom/engine';
import { Eye } from 'lucide-react';
import React from 'react';
import { t } from '../../i18n';
import type { SpectatorInfo } from '../../net/useGameSocket';
import { Avatar } from '../lobby/LobbyParts';
import { isHidden, toggleHidden, useHidden } from './hidden';

/** Everyone else who can talk here. Hiding one of them holds for this table, on this device. */
export const ChatPeople: React.FC<{
  players: Record<Seat, SeatPlayer>;
  spectators: SpectatorInfo[];
  me?: Seat;
}> = ({ players, spectators, me }) => {
  useHidden();
  const people = [
    ...Object.values(players)
      .filter((p) => !p.isBot && p.seat !== me)
      .map((p) => ({ key: p.id, seat: p.seat as Seat | undefined, name: p.name, shown: p.name, avatarUrl: p.avatarUrl })),
    ...spectators.map((s) => ({ key: s.id, seat: undefined, name: `${s.name} (مشاهد)`, shown: s.name, avatarUrl: s.avatarUrl })),
  ];
  if (people.length === 0) return null;

  return (
    <div data-testid="chat-people" className="lobby-scroll shrink-0 max-h-29 overflow-y-auto px-3 py-2 short:py-0 flex flex-wrap short:flex-nowrap gap-2 border-b-2 short:border-b-0 border-[var(--line)]">
      {people.map(({ key, seat, name, shown, avatarUrl }) => {
        const hidden = isHidden(seat, name);
        return (
          <button
            key={key}
            type="button"
            aria-pressed={hidden}
            aria-label={hidden ? t('إلغاء كتم {0}', shown) : t('كتم {0}', shown)}
            onClick={() => toggleHidden(seat, name)}
            className="lobby-choice shrink-0 h-11 ps-1.5 pe-2.5 rounded-xl flex items-center gap-1.5 text-sm font-bold cursor-pointer"
          >
            <Avatar name={shown} url={avatarUrl} className="w-8 h-8 text-sm" />
            <bdi className="max-w-20 truncate">{shown}</bdi>
            {seat === undefined && <Eye role="img" aria-label={t('مشاهد')} className="w-4 h-4 shrink-0" />}
            <span className="border-s-2 border-[var(--line)] ps-2">{hidden ? t('مكتوم') : t('كتم')}</span>
          </button>
        );
      })}
    </div>
  );
};
