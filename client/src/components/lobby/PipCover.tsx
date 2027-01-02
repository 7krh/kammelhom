import React from 'react';
import type { ClientMatchView, QuickStatus, Seat } from '@kammelhom/engine';
import { Bot, Plus } from '../Icons';
import { Logo } from '../Logo';
import { nameOf } from '../../i18n';
import { Avatar, useArt } from './LobbyParts';

/** Across from me, left, right, and me at the bottom: the places of a جلسة from above. */
const PLACES = [2, 3, 1, 0];

interface PipCoverProps {
  /** The room before a match. */
  room: ClientMatchView | null;
  quick: QuickStatus | null;
  name: string;
  avatarUrl?: string;
}

/** The menu in Discord's little window: the camp with the logo, or the جلسة that is filling up. */
export const PipCover: React.FC<PipCoverProps> = ({ room, quick, name, avatarUrl }) => {
  const art = useArt();
  if (!room && !quick) {
    return (
      <div className="pip-cover pip-camp" aria-hidden="true">
        <Logo />
      </div>
    );
  }
  const face = (place: number) => {
    const player = room?.players[((room.viewerSeat + place) % 4) as Seat];
    if (player && !player.open) return player.isBot && !player.avatarUrl
      ? <span className="jalsa-guest" data-computer><Bot /></span>
      : <Avatar name={nameOf(player)} url={player.avatarUrl} />;
    if (!room && place === 0) return <Avatar name={name} url={avatarUrl} />;
    if (quick && place < quick.searching) return <span className="jalsa-guest" />;
    return null;
  };
  return (
    <div className="pip-cover pip-jalsa" aria-hidden="true">
      <div className="jalsa-rug" data-rug="red" data-rolls="done">
        <span className="jalsa-cloth"><span /></span>
        <span className="jalsa-roll" />
        <img src={`${art}/jalsa-pack.webp`} alt="" className="jalsa-cards" />
        {PLACES.map((place) => {
          const who = face(place);
          return (
            <span key={place} className="jalsa-place" data-taken={who ? true : undefined} style={{ '--kind': place % 2, '--turn': `${place * 2 - 3}deg` } as React.CSSProperties}>
              {who ?? <span className="jalsa-free"><Plus /></span>}
            </span>
          );
        })}
      </div>
    </div>
  );
};
