import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LeagueRow } from '@kammelhom/engine';
import { useCalm } from '../../animations/useMotion';
import { soundEngine } from '../../audio/sounds';
import { t } from '../../i18n';
import { playerName } from '../../online/text';
import { Avatar } from '../lobby/LobbyParts';
import { WinBits } from '../modals/MatchPrize';

const SEEN_KEY = 'kammelhom.cups';
const seenCups = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};
const remember = (id: string) => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seenCups().filter((x) => x !== id), id].slice(-50)));
  } catch {
    // Private windows may refuse
  }
};

/** Phones have no empty place in the first column: there the cup stands in the empty side of the standings' head. */
const noRoom = window.matchMedia('(max-width: 639.98px), (max-height: 500px)');
const onRoom = (changed: () => void) => {
  noRoom.addEventListener('change', changed);
  return () => noRoom.removeEventListener('change', changed);
};
export const useCupInHead = () => useSyncExternalStore(onRoom, () => noRoom.matches);

/** When the big chord comes: in match-win for the winner, in rank-reveal for the others. */
const HIT_MS = { mine: 1280, theirs: 660 };

/** An ended league's cup and who won it. The first time, the cup is put on its stand with the music; after that it just stands there. */
export const LeagueCup: React.FC<{ leagueId: string; rows: LeagueRow[]; inHead?: boolean }> = ({ leagueId, rows, inHead }) => {
  const winners = rows.filter((r) => r.place === 1 && r.played > 0);
  const mine = winners.some((r) => r.me);
  const won = winners.length > 0;
  const calm = useCalm();
  const [stage, setStage] = useState<'wait' | 'live' | 'still'>(() => (seenCups().includes(leagueId) ? 'still' : 'wait'));
  const pictures = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!won || stage !== 'wait') return;
    let gone = false;
    const all = [...pictures.current!.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined));
    void Promise.all(all).then(() => {
      if (gone) return;
      remember(leagueId);
      setStage('live');
      if (mine) soundEngine.playMatchResult(true);
      else soundEngine.playReveal();
    });
    return () => void (gone = true);
  }, [won, stage, leagueId, mine]);

  useEffect(() => {
    if (stage !== 'live') return;
    const buzz = mine ? setTimeout(() => soundEngine.vibrate('win'), HIT_MS.mine) : undefined;
    const over = setTimeout(() => setStage('still'), 2900);
    return () => {
      clearTimeout(buzz);
      clearTimeout(over);
    };
  }, [stage, mine]);

  if (!won) return null;
  return (
    <div
      className="league-cup"
      data-testid="league-cup"
      data-stage={stage}
      data-head={inHead || undefined}
      data-calm={calm || undefined}
      style={{ '--hit': `${mine ? HIT_MS.mine : HIT_MS.theirs}ms` } as React.CSSProperties}
    >
      <div ref={pictures} className="cup-scene" aria-hidden="true">
        {['stand', 'stand-on', 'cup', 'lid'].map((n) => (
          <img key={n} className={`cup-${n}`} src={`assets/look/cup-${n}.webp`} alt="" draggable={false} />
        ))}
        {stage === 'live' && !calm && <i className="cup-ring" />}
        {stage === 'live' && !calm && <i className="cup-glint" />}
        {stage === 'live' && !calm && mine && <WinBits />}
      </div>
      <div className="cup-winner">
        <span className="cup-title">{mine ? t('مبروك! فزت بالدوري') : winners.length > 1 ? t('أبطال الدوري') : t('بطل الدوري')}</span>
        <span className="cup-names" data-many={winners.length > 1 || undefined}>
          {winners.slice(0, 3).map((r) => (
            <Avatar key={r.memberId} name={playerName(r.name)} url={r.avatarUrl} className="w-9 h-9 text-base" />
          ))}
          <span className="min-w-0 line-clamp-2 wrap-anywhere">
            {winners.map((r, i) => (
              <React.Fragment key={r.memberId}>
                {i > 0 && ' + '}
                <bdi>{playerName(r.name)}</bdi>
              </React.Fragment>
            ))}
          </span>
        </span>
      </div>
    </div>
  );
};
