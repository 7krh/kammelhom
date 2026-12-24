import React, { useState } from 'react';
import { Search } from 'lucide-react';
import type { AdminPlayer } from '@kammelhom/engine';
import { api } from '../../online/api';
import { count, day, playerName } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, Button, Empty, Field, Page, Problem, QUIET, RoleMark, Row, useAction } from '../ui';
import { href } from '../route';
import '../english/sections';

/** Still there after looking at one of them. */
let last: { name: string; found: AdminPlayer[] | null } = { name: '', found: null };

const Players: React.FC = () => {
  const [name, setName] = useState(last.name);
  const [found, setFound] = useState(last.found);
  const { busy, error, run } = useAction();
  const asked = name.trim();
  return (
    <Page title={t('اللاعبين')}>
      <form
        className="adm-card p-3.5 sm:p-4 flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const answer = await run(api<{ players: AdminPlayer[] }>('GET', `/admin/players?name=${encodeURIComponent(asked)}`));
          if (!answer) return;
          last = { name: asked, found: answer.players };
          setFound(answer.players);
        }}
      >
        <div className="flex items-end gap-2">
          <Field
            label={t('أول اسم اللاعب، أو رقمه كامل')}
            className="flex-1"
            type="search"
            autoComplete="off"
            maxLength={40}
            data-testid="admin-search"
            value={name}
            onChange={setName}
          />
          <Button type="submit" kind="main" busy={busy} disabled={!asked} aria-label={t('ابحث')} icon={<Search className="w-5 h-5" />} className="min-h-12" />
        </div>
        <Problem error={error} />
      </form>
      {found && (
        <div className="adm-card p-2.5 flex flex-col gap-2">
          {found.length === 0 && <Empty>{t('ما لقينا أحد بهذا الاسم')}</Empty>}
          {found.map((p) => (
            <Row key={p.id} testId="admin-found" href={href('players', p.id)}>
              <Avatar name={playerName(p.name)} url={p.avatarUrl} />
              <span className="flex-1 min-w-0 leading-snug">
                <bdi className="block text-base font-bold truncate">{playerName(p.name)}</bdi>
                <span className={`${QUIET} block`}>
                  {p.guest ? t('ضيف') : t('عنده حساب')} · {count(p.stats.played, 'match')} · {t('آخر دخول {0}', day(p.lastSeenAt))}
                </span>
              </span>
              {(p.bannedUntil ?? 0) > Date.now() && <span className="adm-mark" data-warn>{t('موقوف')}</span>}
              {p.role && <RoleMark role={p.role} />}
            </Row>
          ))}
        </div>
      )}
    </Page>
  );
};
export default Players;
