import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bot, Clock, Eye, Lock, Plus, User } from '../Icons';
import { useLiveResting } from '../../net/resting';
import type { PublicRoomSummary } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { Avatar, useArt, useGlide } from './LobbyParts';

export const canSit = (room: PublicRoomSummary) => room.phase === 'waiting' && room.openSeats > 0;

const RUGS = ['red', 'blue', 'black', 'green'];
/** A table looks the same for everybody who sees it: its rug, its cushions and how they lie. */
const lookOf = (id: string) => [...id].reduce((sum, c) => (sum * 3 + c.charCodeAt(0)) % 9973, 0);
/** Places 0 and 3 sit across from each other, and so do 1 and 2: partners have the same cushions. */
const cushion = (look: number, i: number) => {
  const kind = (look + (i % 3 ? (look >> 2) % 3 : 0)) % 3;
  return {
    // The red cushion (2) melts into the red rug and the black one with red stripes
    '--kind': kind === 2 && look % 2 === 0 ? (look >> 2) % 2 : kind,
    '--turn': `${((look * (i + 3)) % 9) - 4}deg`,
  } as React.CSSProperties;
};

/** Every جلسة already shown in this visit. */
const seen = new Set<string>();

/** Which ones open while the player looks. Those in the first answer, or just after it, were already there. */
function useOpening(rooms: PublicRoomSummary[], connected: boolean) {
  const looking = useRef(false);
  const before = useRef(connected ? null : rooms);
  if (!connected) before.current = rooms;
  const answered = connected && rooms !== before.current;
  useEffect(() => {
    if (!answered) return;
    const timer = window.setTimeout(() => (looking.current = true), 1000);
    return () => {
      window.clearTimeout(timer);
      looking.current = false;
    };
  }, [answered]);
  useEffect(() => rooms.forEach((room) => seen.add(room.roomId)), [rooms]);
  return (room: PublicRoomSummary) => looking.current && !seen.has(room.roomId);
}

/** What closes lifts off the sand for a moment instead of being cut away: a picture of it stays behind and fades. */
function useLeaving<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    return () => {
      const ground = el.closest<HTMLElement>('.jalsa-ground');
      if (!ground || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const [was, on] = [el.getBoundingClientRect(), ground.getBoundingClientRect()];
      const alone = !el.nextElementSibling && !el.previousElementSibling;
      const picture = el.cloneNode(true) as T;
      // After React is done: the whole page may be going, and in development everything mounts twice
      queueMicrotask(() => {
        if (el.isConnected || !ground.isConnected) return;
        // The camp that waited for the first answer goes at once, like everything that was already there
        if (el.matches('.jalsa-none') && !ground.querySelector('.jalsa.animate-fade-in')) return;
        for (const part of [picture, ...picture.querySelectorAll('[data-testid], [data-rolls]')]) {
          part.removeAttribute('data-testid');
          part.removeAttribute('data-rolls');
        }
        picture.classList.remove('animate-fade-in');
        picture.removeAttribute('data-arrives');
        const gone = document.createElement('div');
        gone.className = 'jalsa-gone';
        gone.inert = true;
        gone.style.cssText = `left:${was.left - on.left - ground.clientLeft}px;top:${was.top - on.top - ground.clientTop + ground.scrollTop}px;width:${was.width}px;height:${was.height}px`;
        gone.append(picture);
        if (!alone) gone.append(document.createElement('i')); // one alone is drawn larger
        gone.addEventListener('animationend', (e) => e.target === gone && gone.remove());
        ground.prepend(gone);
      });
    };
  }, []);
  return ref;
}

/** One place at the rug. Whoever gets up is still seen leaving it. */
const Place: React.FC<{ who?: 'guest' | 'computer'; host?: React.ReactNode; style: React.CSSProperties }> = ({ who, host, style }) => {
  const [seen, setSeen] = useState(who);
  if (who && who !== seen) setSeen(who);
  const leaves = !who && seen;
  return (
    <span className="jalsa-place" data-taken={!!who || undefined} data-leaves={!!leaves || undefined} style={style}>
      {!who && <span className="jalsa-free"><Plus /></span>}
      {host ?? (seen && (
        <span className="jalsa-guest" data-computer={seen === 'computer' || undefined} onAnimationEnd={leaves ? () => setSeen(undefined) : undefined}>
          {seen === 'computer' ? <Bot /> : <User />}
        </span>
      ))}
    </span>
  );
};

/** The table from above: its rug and four places. We know the host's face, and of the others only that they sit there. */
const Rug: React.FC<{ room: PublicRoomSummary; opening: boolean }> = ({ room, opening }) => {
  const look = lookOf(room.roomId);
  const art = useArt();
  const cards = room.phase === 'waiting' ? 'pack' : 'thrown';
  // Rolled out once, or simply there; who comes later sits down at once. Counted from the first frame drawn.
  const [laid, setLaid] = useState(false);
  useEffect(() => {
    let timer = 0;
    const frame = requestAnimationFrame(() => (timer = window.setTimeout(() => setLaid(true), 1200)));
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div className="jalsa-rug" data-rug={RUGS[look % 4]} data-rolls={laid ? 'done' : opening ? 'out' : undefined} role="img" aria-label={`${room.playerCount}/4`}>
      <span className="jalsa-cloth"><span /></span>
      <span className="jalsa-roll" />
      <img key={cards} src={`${art}/jalsa-${cards}.webp`} alt="" draggable={false} className="jalsa-cards" />
      {[0, 1, 2, 3].map((i) => (
        <Place
          key={i}
          who={i < room.playerCount ? 'guest' : i < 4 - room.openSeats ? 'computer' : undefined}
          host={
            i === 0 && room.playerCount > 0 ? (
              <span className="jalsa-host"><Avatar name={room.hostName} url={room.hostAvatarUrl} className="w-full h-full" /></span>
            ) : undefined
          }
          style={cushion(look, i)}
        />
      ))}
    </div>
  );
};

interface TableProps {
  room: PublicRoomSummary;
  opens: boolean;
  connected: boolean;
  onJoin: (room: PublicRoomSummary) => void;
}

const Table: React.FC<TableProps> = ({ room, opens, connected, onJoin }) => {
  const joinable = canSit(room);
  const [opening] = useState(opens);
  const row = useLeaving<HTMLLIElement>();
  return (
    <li ref={row} data-testid={`session-card-${room.roomId}`} className={opening ? 'jalsa animate-fade-in' : 'jalsa'}>
      <Rug room={room} opening={opening} />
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

/** Nobody plays yet: the camp waits. */
const Camp: React.FC<{ arrives: boolean; children: React.ReactNode }> = ({ arrives, children }) => (
  <div ref={useLeaving<HTMLDivElement>()} className="jalsa-none" data-arrives={arrives || undefined}>
    <span className="jalsa-camp" />
    <div>{children}</div>
  </div>
);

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
  const opens = useOpening(rooms, connected);
  // The camp fades in where the last جلسة closed, and is simply there when the page opens
  const had = useRef(false);
  if (rooms.length > 0) had.current = true;
  const free = rooms.filter(canSit).length;
  const sorted = [...rooms].sort((a, b) => Number(canSit(b)) - Number(canSit(a)));
  return (
    <section data-empty={rooms.length === 0 || undefined} className="home-tables lobby-panel sm:h-0 sm:min-h-full flex flex-col" aria-labelledby="open-tables">
      <h2 id="open-tables" className="px-4 lg:px-5 min-h-12 lg:min-h-14 flex items-center text-base lg:text-lg font-bold shrink-0">
        {t('جلسات مفتوحة')}
        {free > 0 && <span className="jalsa-count ms-2 min-w-6 h-6 px-1.5 rounded-full text-[var(--night-700)] text-sm flex items-center justify-center">{free}</span>}
      </h2>
      <div data-testid="sessions-list" className="jalsa-ground flex-1 min-h-0 lobby-scroll border-t-2 border-[var(--line)] flex flex-col">
        {rooms.length === 0 ? (
          <Camp arrives={had.current}>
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
          </Camp>
        ) : (
          <ul ref={list} className="jalsa-list">
            {sorted.map((room) => (
              <Table key={room.roomId} room={room} opens={opens(room)} connected={connected} onJoin={onJoin} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
