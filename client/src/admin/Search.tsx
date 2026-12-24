import React, { useEffect, useState } from 'react';
import { Search as SearchIcon } from 'lucide-react';
import type { AdminGames, AdminPlayer, AdminPlayers, LiveGame } from '@kammelhom/engine';
import { api } from '../online/api';
import { playerName } from '../online/text';
import { t } from '../i18n';
import { LobbyDialog } from '../components/lobby/LobbyParts';
import { Avatar, Field, KIND_NAMES, QUIET, Row, useStaff } from './ui';
import { findLive } from './gameList';
import { findPlaces, type Place } from './menu';
import { useGroups } from './Nav';
import { href } from './route';

/** Scrolls to a card once its page is there. */
function show(at: string, tries = 20): void {
  const card = document.querySelector(`[data-testid="${at}"]`);
  if (card) card.scrollIntoView({ block: 'center' });
  else if (tries > 0) window.setTimeout(() => show(at, tries - 1), 100);
}

const Part: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => (
  <section aria-label={name} className="flex flex-col gap-2">
    <h3 className={QUIET}>{name}</h3>
    {children}
  </section>
);

const Box: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { can } = useStaff();
  const groups = useGroups();
  const [text, setText] = useState('');
  const [players, setPlayers] = useState<{ asked: string; found: AdminPlayer[] } | null>(null);
  const [live, setLive] = useState<LiveGame[]>([]);
  const asked = text.trim();
  const [seesPlayers, seesGames] = [can('players'), can('games')];
  useEffect(() => {
    if (seesGames) void api<AdminGames>('GET', '/admin/games').then((a) => a.ok && setLive(a.games));
  }, [seesGames]);
  useEffect(() => {
    if (!asked || !seesPlayers) return;
    let isOld = false;
    const id = window.setTimeout(async () => {
      const answer = await api<AdminPlayers>('GET', `/admin/players?name=${encodeURIComponent(asked)}`);
      if (!isOld) setPlayers({ asked, found: answer.ok ? answer.players.slice(0, 8) : [] });
    }, 250);
    return () => {
      isOld = true;
      window.clearTimeout(id);
    };
  }, [asked, seesPlayers]);

  const places = findPlaces(asked, groups, can, t);
  const games = asked ? findLive(live, { text: asked, kind: '', stuck: false }).filter((g) => g.id).slice(0, 5) : [];
  const people = asked ? (players?.found ?? []) : [];
  const isWaiting = asked !== '' && seesPlayers && players?.asked !== asked;
  const isEmpty = asked !== '' && !isWaiting && places.length + games.length + people.length === 0;
  const linkOf = (p: Place) => href(p.section, p.id);
  return (
    <LobbyDialog title={t('بحث')} testId="admin-search-box" maxWidth="max-w-lg" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.currentTarget.querySelector<HTMLAnchorElement>('a')?.click();
        }}
        onClick={(e) => (e.target as Element).closest('a') && onClose()}
      >
        <Field
          label={seesPlayers ? t('لاعب، أو كود جلسة، أو صفحة') : t('كود جلسة أو صفحة')}
          type="search"
          autoComplete="off"
          maxLength={40}
          data-testid="admin-find"
          value={text}
          onChange={setText}
        />
        <div aria-live="polite" className="flex flex-col gap-4 min-h-24">
          {people.length > 0 && (
            <Part name={t('اللاعبين')}>
              {people.map((p) => (
                <Row key={p.id} href={href('players', p.id)} testId="admin-hit">
                  <Avatar name={playerName(p.name)} url={p.avatarUrl} className="w-8 h-8 text-sm" />
                  <bdi className="flex-1 min-w-0 text-base font-bold truncate">{playerName(p.name)}</bdi>
                  {p.online && <span className="adm-online" aria-hidden="true" />}
                </Row>
              ))}
            </Part>
          )}
          {games.length > 0 && (
            <Part name={t('جلسات شغالة')}>
              {games.map((g) => (
                <Row key={g.id} href={href('games', g.id)} testId="admin-hit">
                  <span className="flex-1 min-w-0 leading-snug">
                    <span className="block text-base font-bold">{t(KIND_NAMES[g.kind])}</span>
                    <bdi className={`${QUIET} block truncate`}>{g.people.map((p) => playerName(p.name)).join(' · ')}</bdi>
                  </span>
                </Row>
              ))}
            </Part>
          )}
          {places.length > 0 && (
            <Part name={t('الصفحات')}>
              {places.map((p) => (
                <span key={p.name} onClick={() => p.at && show(p.at)}>
                  <Row href={linkOf(p)} testId="admin-hit">
                    <span className="flex-1 min-w-0 text-base font-bold">{t(p.name)}</span>
                  </Row>
                </span>
              ))}
            </Part>
          )}
          {isEmpty && <p className={QUIET}>{t('ما لقينا شيء بهذا البحث')}</p>}
        </div>
      </form>
    </LobbyDialog>
  );
};

/** One search for players, running games and pages. Also with Ctrl+K. */
export const Search: React.FC = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      // The key itself, so it also works on an Arabic keyboard
      if (e.code !== 'KeyK' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      if (!document.querySelector('dialog[open]')) setOpen(true);
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={t('بحث')} data-testid="admin-open-search" onClick={() => setOpen(true)} className="adm-find">
        <SearchIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline flex-1 text-start">{t('ابحث عن أي شيء')}</span>
        <kbd dir="ltr" className="hidden lg:inline text-xs font-bold opacity-70">Ctrl K</kbd>
      </button>
      {open && <Box onClose={() => setOpen(false)} />}
    </>
  );
};
