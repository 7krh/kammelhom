import React from 'react';
import { Bot, Clock, Eye, Lock, Plus, User } from 'lucide-react';
import { useLiveResting } from '../../net/resting';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { Avatar, useGlide } from './LobbyParts';

export const canSit = (room: PublicRoomSummary) => room.phase === 'waiting' && room.openSeats > 0;

const RUGS = ['red', 'blue', 'black', 'green'];
/** A table keeps the same rug for everybody who sees it. */
const rugOf = (id: string) => RUGS[[...id].reduce((sum, c) => sum * 3 + c.charCodeAt(0), 0) % RUGS.length];

/** The table from above: its rug and four places. We know the host's face, and of the others only that they sit there. */
const Rug: React.FC<{ room: PublicRoomSummary }> = ({ room }) => (
  <div className="jalsa-rug" data-rug={rugOf(room.roomId)} role="img" aria-label={`${room.playerCount}/4`}>
    <img src={`assets/look/jalsa-${room.phase === 'waiting' ? 'pack' : 'thrown'}.webp`} alt="" draggable={false} className="jalsa-cards" />
    {[0, 1, 2, 3].map((i) => (
      <span key={i} className="jalsa-place">
        {i < room.playerCount ? (
          i === 0 ? (
            <Avatar name={room.hostName} url={room.hostAvatarUrl} className="w-full h-full" />
          ) : (
            <span className="jalsa-guest"><User /></span>
          )
        ) : i < 4 - room.openSeats ? (
          <span className="jalsa-guest" data-computer><Bot /></span>
        ) : (
          <span className="jalsa-free"><Plus /></span>
        )}
      </span>
    ))}
  </div>
);

const Table: React.FC<{ room: PublicRoomSummary; connected: boolean; onJoin: (room: PublicRoomSummary) => void }> = ({
  room,
  connected,
  onJoin,
}) => {
  const joinable = canSit(room);
  return (
    <li data-testid={`session-card-${room.roomId}`} className="jalsa animate-fade-in">
      <Rug room={room} />
      <div className="jalsa-about">
        <div className="flex items-center gap-1 text-[15px] leading-snug font-bold">
          {room.hasPassword && (
            <Lock data-testid={`lock-icon-${room.roomId}`} aria-label={t('خاصة')} className="w-4 h-4 shrink-0" />
          )}
          <bdi className="truncate">{room.hostName}</bdi>
        </div>
        {room.contest?.kind === 'league' && <bdi className="block truncate text-xs font-bold">{room.contest.name}</bdi>}
        <div className="flex items-center gap-2 text-xs font-bold whitespace-nowrap">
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
        className={`${joinable ? 'btn-sand' : 'btn-night'} jalsa-join h-11 px-4 rounded-xl text-sm font-bold cursor-pointer`}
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
      <div data-testid="sessions-list" className="jalsa-ground flex-1 min-h-0 lobby-scroll border-t-2 border-[var(--line)] flex flex-col">
        {rooms.length === 0 ? (
          <div className="jalsa-none">
            <div>
              <span>{connected ? t('ما فيه جلسات مفتوحة الحين') : t(resting ? 'اللعب المباشر متوقف شوي ويرجع قريب' : 'جاري الاتصال...')}</span>
              {connected && (
                <button
                  type="button"
                  onClick={onOpen}
                  className="btn-sand h-11 px-4 sm:px-5 shrink-0 whitespace-nowrap rounded-xl text-sm lg:text-base font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  {t('افتح أول جلسة')}
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul ref={list} className="jalsa-list">
            {sorted.map((room) => (
              <Table key={room.roomId} room={room} connected={connected} onJoin={onJoin} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
