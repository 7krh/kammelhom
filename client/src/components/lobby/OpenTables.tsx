import React from 'react';
import { Clock, Eye, Lock, Plus } from 'lucide-react';
import { useLiveResting } from '../../net/resting';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { Avatar, Places, useGlide } from './LobbyParts';

export const canSit = (room: PublicRoomSummary) => room.phase === 'waiting' && room.openSeats > 0;

const TableRow: React.FC<{ room: PublicRoomSummary; connected: boolean; onJoin: (room: PublicRoomSummary) => void }> = ({
  room,
  connected,
  onJoin,
}) => {
  const joinable = canSit(room);
  return (
    <li
      data-testid={`session-card-${room.roomId}`}
      className="animate-fade-in shrink-0 rounded-xl bg-[var(--night-500)] px-2.5 lg:px-4 py-2 lg:py-3 flex items-center gap-2.5 lg:gap-4"
    >
      <Avatar name={room.hostName} url={room.hostAvatarUrl} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 text-sm lg:text-base font-bold">
          {room.hasPassword && (
            <Lock
              data-testid={`lock-icon-${room.roomId}`}
              aria-label={t('خاصة')}
              className="w-4 h-4 text-[#f0c662] shrink-0"
            />
          )}
          <bdi className="truncate">{room.hostName}</bdi>
        </div>
        <div className="mt-1 flex items-center gap-2.5 text-xs font-semibold text-[#d9c7a4] whitespace-nowrap">
          <span role="img" aria-label={`${room.playerCount}/4`} className="flex items-center gap-1">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={`w-2.5 h-2.5 rotate-45 rounded-[2px] ${i < room.playerCount ? 'bg-[#e3ac36]' : 'bg-[var(--night-900)]'}`}
              />
            ))}
          </span>
          {room.contest?.kind === 'league' && <bdi className="min-w-0 truncate text-[#f0c662]">{room.contest.name}</bdi>}
          <span>{room.ruleMode === 'qayd' ? t('حر') : t('محدود')}</span>
          <span className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            {room.turnTimeoutSec === 0 ? t('مفتوح') : t('{0}ث', room.turnTimeoutSec)}
          </span>
          {room.spectatorCount > 0 && (
            <span className="flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" />
              {room.spectatorCount}
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        disabled={!connected}
        onClick={() => onJoin(room)}
        className={`${joinable ? 'btn-sand' : 'btn-night'} h-11 px-4 rounded-xl text-sm font-bold shrink-0 cursor-pointer`}
      >
        {joinable ? t('انضمام') : t('مشاهدة')}
      </button>
    </li>
  );
};

interface OpenTablesProps {
  rooms: PublicRoomSummary[];
  connected: boolean;
  onJoin: (room: PublicRoomSummary) => void;
  onOpen: () => void;
}

/** Tables anyone can join come first, then the ones to watch. The server keeps the list fresh. */
export const OpenTables: React.FC<OpenTablesProps> = ({ rooms, connected, onJoin, onOpen }) => {
  const list = useGlide<HTMLUListElement>();
  const resting = useLiveResting();
  const free = rooms.filter(canSit).length;
  const sorted = [...rooms].sort((a, b) => Number(canSit(b)) - Number(canSit(a)));
  return (
    <section data-empty={rooms.length === 0 || undefined} className="home-tables lobby-panel sm:h-0 sm:min-h-full flex flex-col" aria-labelledby="open-tables">
      <h2 id="open-tables" className="px-4 lg:px-5 min-h-12 lg:min-h-14 flex items-center text-base lg:text-lg font-bold shrink-0">
        {t('جلسات مفتوحة')}
        {free > 0 && <span className="ms-2 min-w-6 h-6 px-1.5 rounded-full bg-[#f8ebcf] text-[var(--night-700)] text-sm flex items-center justify-center">{free}</span>}
      </h2>
      <div data-testid="sessions-list" className="flex-1 min-h-0 lobby-scroll border-t-2 border-[var(--line)] bg-black/15 flex flex-col">
        {rooms.length === 0 ? (
          <div className="flex-1 flex sm:flex-col items-center sm:justify-center gap-3 p-3 pb-3.5 sm:p-4 sm:pb-5 sm:text-center text-sm lg:text-base font-semibold leading-snug text-[#d9c7a4]">
            <Places accepted={0} className="h-13 sm:h-20 lg:h-32" />
            <span className="max-sm:flex-1">{connected ? t('ما فيه جلسات مفتوحة الحين') : t(resting ? 'اللعب المباشر متوقف شوي ويرجع قريب' : 'جاري الاتصال...')}</span>
            {connected && (
              <button
                type="button"
                onClick={onOpen}
                className="btn-sand h-11 px-3 sm:px-5 shrink-0 rounded-xl text-sm lg:text-base font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-5 h-5" />
                {t('افتح أول جلسة')}
              </button>
            )}
          </div>
        ) : (
          <ul ref={list} className="relative p-2 lg:p-4 flex flex-col gap-2 lg:gap-2.5">
            {sorted.map((room) => (
              <TableRow key={room.roomId} room={room} connected={connected} onJoin={onJoin} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
