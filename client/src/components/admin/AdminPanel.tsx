import React, { useState } from 'react';
import { Ban, Check, ChevronLeft, MessageSquareOff, Search } from 'lucide-react';
import {
  FOREVER,
  type AdminAction,
  type AdminLogLine,
  type AdminOverview,
  type AdminPlayer,
  type AdminReport,
  type MatchKind,
  type PlayerReportReason,
} from '@kammelhom/engine';
import { api, useApi, usePages } from '../../online/api';
import { count, day, dayAndTime, playerName } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, Choice, LobbyDialog } from '../lobby/LobbyParts';
import { DAY, Empty, Failed, LABEL, Loading, Problem, useAction } from '../lobby/OnlineParts';

const KINDS: Record<MatchKind, string> = {
  quick: 'لعب سريع',
  ranked: 'تنافسي',
  league: 'دوري',
  friends: 'جلسة مفتوحة',
  bots: 'ضد الكمبيوتر',
};
const REASONS: Record<PlayerReportReason, string> = {
  cheating: 'غش',
  bot: 'برنامج يلعب عنه',
  left: 'خرّب الصكة',
  abuse: 'إساءة',
};

const row = 'online-row rounded-xl px-3.5 py-2.5';
const quiet = 'text-sm font-semibold text-[#d9c7a4]';

const Tile: React.FC<{ label: string; value: number | string }> = ({ label, value }) => (
  <div className={`${row} text-center leading-tight`}>
    <div className="text-2xl font-bold text-[#f0c662]">{value}</div>
    <div className={quiet}>{label}</div>
  </div>
);

const More: React.FC<{ next?: string | number | null; loading: boolean; load: (after: string | number) => void }> = ({ next, loading, load }) =>
  next ? (
    <button type="button" disabled={loading} onClick={() => load(next)} className="btn-night h-11 rounded-xl text-sm font-bold cursor-pointer">
      {t('المزيد')}
    </button>
  ) : null;

const Today: React.FC = () => {
  const { data, error, reload } = useApi<AdminOverview>('/admin/overview');
  if (!data) return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />;
  const [today] = data.days;
  const total = (d: AdminOverview['days'][number]) => Object.values(d.started).reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2.5">
        <Tile label={t('متصلين الحين')} value={data.people} />
        <Tile label={t('جلسات شغالة')} value={data.tables} />
        <Tile label={t('بلاغات جديدة')} value={data.moreReports ? `${data.reports}+` : data.reports} />
      </div>
      {!today ? (
        <Empty>{t('ما فيه أرقام للحين')}</Empty>
      ) : (
        <table className="w-full text-sm sm:text-base font-semibold text-center">
          <thead>
            <tr className="text-[#d9c7a4]">
              {['اليوم', 'زوار', 'جدد', 'لعبوا', 'صكات'].map((name) => (
                <th key={name} scope="col" className="pb-1.5 font-bold first:text-start">
                  {t(name)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.days.map((d) => (
              <tr key={d.day} className="border-t border-[var(--night-400)]">
                <th scope="row" className="py-2 text-start">{day(Date.parse(`${d.day}T12:00:00+03:00`))}</th>
                <td>{d.visitors}</td>
                <td>{d.newPlayers}</td>
                <td>{d.players}</td>
                <td>{total(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

const reportsOf = (page: { reports: AdminReport[] }) => page.reports;

const Reports: React.FC<{ onPlayer: (id: string) => void }> = ({ onPlayer }) => {
  const { rows, next, error, loading, load } = usePages<{ reports: AdminReport[]; next?: string }, AdminReport>('/admin/reports', reportsOf);
  const [closed, setClosed] = useState<string[]>([]);
  const closing = useAction();
  if (!rows) return error ? <Failed error={error} onRetry={() => void load()} /> : <Loading />;
  const open = rows.filter((r) => !closed.includes(r.id));
  return (
    <div className="flex flex-col gap-2.5">
      {open.length === 0 && !next && <Empty>{t('ما فيه بلاغات')}</Empty>}
      {open.map((r) => (
        <article key={r.id} data-testid="admin-report" className={`${row} flex flex-col gap-2`}>
          <div className="flex items-center gap-3">
            <Avatar name={playerName(r.about.name)} url={r.about.avatarUrl} />
            <div className="flex-1 min-w-0 leading-snug">
              <div className="text-base font-bold truncate">
                <bdi>{playerName(r.about.name)}</bdi> <span className="text-[#f0c662]">{t(REASONS[r.reason])}</span>
              </div>
              <div className={quiet}>
                {t('من {0}', playerName(r.by.name))} · {t(KINDS[r.table])} · {dayAndTime(r.at)}
              </div>
            </div>
          </div>
          {r.said.length > 0 && (
            <ul className="rounded-lg bg-[var(--night-900)] px-3 py-2 text-sm font-semibold break-words" aria-label={t('آخر كلامه')}>
              {r.said.map((line, i) => (
                <li key={i} dir="auto">{line}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onPlayer(r.about.id)} disabled={!r.about.name} className="btn-sand h-11 rounded-xl text-sm font-bold cursor-pointer">
              {t('افتح اللاعب')}
            </button>
            <button
              type="button"
              data-testid="admin-report-close"
              disabled={closing.busy}
              onClick={async () => (await closing.run(api('POST', '/admin/reports/close', { id: r.id }))) && setClosed((c) => [...c, r.id])}
              className="btn-night h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              {t('خلصت منه')}
            </button>
          </div>
        </article>
      ))}
      <Problem error={closing.error ?? error ?? null} />
      <More next={next} loading={loading} load={(after) => void load(after)} />
    </div>
  );
};

const endOf = (until: number) => (until >= FOREVER ? t('للأبد') : t('إلى {0}', dayAndTime(until)));

function said({ action, until, oldName }: AdminLogLine): string {
  if (action === 'rename') return t('تغيّر الاسم من {0}', oldName ?? '');
  if (action === 'ban') return until ? `${t('إيقاف')} ${endOf(until)}` : t('رجع يلعب');
  return until ? `${t('منع كتابة')} ${endOf(until)}` : t('رجع يكتب');
}

const Log: React.FC<{ lines: AdminLogLine[]; withName?: boolean }> = ({ lines, withName }) => (
  <ul className="flex flex-col gap-2">
    {lines.map((l, i) => (
      <li key={`${l.at}-${i}`} className={`${row} leading-snug`}>
        <div className="text-base font-bold break-words">
          {withName && <bdi className="text-[#f0c662]">{playerName(l.about.name)}</bdi>}{withName && ': '}
          {said(l)}
        </div>
        <div className={quiet}>
          <bdi>{l.by}</bdi> · {dayAndTime(l.at)}
        </div>
      </li>
    ))}
  </ul>
);

const TERMS = [
  ['يوم', DAY],
  ['أسبوع', 7 * DAY],
  ['للأبد', FOREVER],
] as const;

const Penalty: React.FC<{ label: string; icon: React.ReactNode; until?: number; busy: boolean; onSet: (until: number) => void; testId: string }> = ({
  label, icon, until = 0, busy, onSet, testId,
}) => {
  const isOn = until > Date.now();
  return (
    <section className="flex flex-col gap-2" data-testid={testId}>
      <h3 className="text-base font-bold flex items-center gap-2">
        {icon}
        {label}
        {isOn && <span className="text-sm text-[#f0c662]">{endOf(until)}</span>}
      </h3>
      {isOn ? (
        <button type="button" disabled={busy} onClick={() => onSet(0)} className="btn-sand h-11 rounded-xl text-sm font-bold cursor-pointer">
          {t('شيله عنه')}
        </button>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {TERMS.map(([name, ms]) => (
            <button
              key={name}
              type="button"
              disabled={busy}
              onClick={() => onSet(ms === FOREVER ? FOREVER : Date.now() + ms)}
              className="btn-night h-11 rounded-xl text-sm font-bold cursor-pointer"
            >
              {t(name)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
};

const Player: React.FC<{ id: string; onBack: () => void }> = ({ id, onBack }) => {
  const { data, error, reload } = useApi<{ player: AdminPlayer; log: AdminLogLine[] }>(`/admin/players/${id}`);
  const [name, setName] = useState<string | null>(null);
  const action = useAction();
  if (!data) return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />;
  const { player, log } = data;
  const act = async (what: AdminAction) => {
    if (!(await action.run(api('POST', `/admin/players/${id}`, what)))) return;
    setName(null);
    void reload();
  };
  const typed = (name ?? player.name).trim();
  return (
    <div className="flex flex-col gap-5" data-testid="admin-player">
      <div className="flex items-center gap-3">
        <Avatar name={playerName(player.name)} url={player.avatarUrl} className="w-14 h-14 text-xl" />
        <div className="flex-1 min-w-0 leading-snug">
          <bdi className="block text-lg font-bold truncate">{playerName(player.name)}</bdi>
          <div className={quiet}>
            {player.guest ? t('ضيف') : t('عنده حساب')} · {count(player.stats.played, 'match')} · {t('آخر دخول {0}', day(player.lastSeenAt))}
          </div>
        </div>
        <button type="button" onClick={onBack} className="btn-night h-11 px-4 rounded-xl text-sm font-bold cursor-pointer">
          {t('رجوع')}
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act({ action: 'rename', name: typed });
        }}
      >
        <label htmlFor="admin-name" className={`${LABEL} block mb-1.5`}>{t('اسمه في اللعبة')}</label>
        <div className="flex gap-2">
          <input
            id="admin-name"
            data-quiet
            dir="auto"
            maxLength={24}
            value={name ?? player.name}
            onChange={(e) => setName(e.target.value)}
            className="lobby-field select-text flex-1 min-w-0 h-12 rounded-xl px-3.5 text-base font-bold"
          />
          <button type="submit" disabled={action.busy || !typed || typed === player.name} className="btn-sand h-12 px-5 rounded-xl text-sm font-bold cursor-pointer">
            {t('حفظ')}
          </button>
        </div>
      </form>
      {player.admin ? (
        <p className={quiet}>{t('هذا من الإدارة، ما ينوقف')}</p>
      ) : (
        <>
          <Penalty testId="admin-mute" label={t('منع كتابة')} icon={<MessageSquareOff className="w-5 h-5" />} until={player.mutedUntil} busy={action.busy} onSet={(until) => void act({ action: 'mute', until })} />
          <Penalty testId="admin-ban" label={t('إيقاف')} icon={<Ban className="w-5 h-5" />} until={player.bannedUntil} busy={action.busy} onSet={(until) => void act({ action: 'ban', until })} />
          <p className={`${quiet} -mt-3`}>{t('الموقوف يكمّل صكته، وبعدها يلعب ضد الكمبيوتر بس.')}</p>
        </>
      )}
      <Problem error={action.error} />
      {log.length > 0 && (
        <section>
          <h3 className={`${LABEL} mb-2`}>{t('وش صار معه')}</h3>
          <Log lines={log} />
        </section>
      )}
    </div>
  );
};

const Players: React.FC<{ onPlayer: (id: string) => void }> = ({ onPlayer }) => {
  const [name, setName] = useState('');
  const [found, setFound] = useState<AdminPlayer[] | null>(null);
  const search = useAction();
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const answer = await search.run(api<{ players: AdminPlayer[] }>('GET', `/admin/players?name=${encodeURIComponent(name.trim())}`));
          if (answer) setFound(answer.players);
        }}
      >
        <input
          data-testid="admin-search"
          aria-label={t('أول اسم اللاعب')}
          placeholder={t('أول اسم اللاعب')}
          dir="auto"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          className="lobby-field select-text flex-1 min-w-0 h-12 rounded-xl px-3.5 text-base font-bold"
        />
        <button type="submit" disabled={search.busy || !name.trim()} aria-label={t('ابحث')} className="btn-go w-14 h-12 rounded-xl flex items-center justify-center cursor-pointer">
          <Search className="w-5 h-5" />
        </button>
      </form>
      <Problem error={search.error} />
      {found?.length === 0 && <Empty>{t('ما لقينا أحد بهذا الاسم')}</Empty>}
      {found?.map((p) => (
        <button key={p.id} type="button" data-testid="admin-found" onClick={() => onPlayer(p.id)} className={`${row} flex items-center gap-3 text-start cursor-pointer`}>
          <Avatar name={playerName(p.name)} url={p.avatarUrl} />
          <span className="flex-1 min-w-0 leading-snug">
            <bdi className="block text-base font-bold truncate">{playerName(p.name)}</bdi>
            <span className={quiet}>
              {p.guest ? t('ضيف') : t('عنده حساب')} · {count(p.stats.played, 'match')}
              {(p.bannedUntil ?? 0) > Date.now() && <span className="text-[#f0c662]"> {t('موقوف')}</span>}
            </span>
          </span>
          <ChevronLeft className="w-5 h-5 shrink-0 ltr:rotate-180" />
        </button>
      ))}
    </div>
  );
};

const linesOf = (page: { log: AdminLogLine[] }) => page.log;

const History: React.FC = () => {
  const { rows, next, error, loading, load } = usePages<{ log: AdminLogLine[]; next?: string }, AdminLogLine>('/admin/log', linesOf);
  if (!rows) return error ? <Failed error={error} onRetry={() => void load()} /> : <Loading />;
  return (
    <div className="flex flex-col gap-2.5">
      {rows.length === 0 ? <Empty>{t('ما صار شيء للحين')}</Empty> : <Log lines={rows} withName />}
      <More next={next} loading={loading} load={(after) => void load(after)} />
    </div>
  );
};

const TABS = [
  ['today', 'اليوم'],
  ['reports', 'البلاغات'],
  ['players', 'اللاعبين'],
  ['log', 'السجل'],
] as const;

/** For the people who run the game. The server checks every request again. */
const AdminPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('today');
  const [player, setPlayer] = useState<string | null>(null);
  return (
    <LobbyDialog title={t('لوحة الإدارة')} testId="admin-panel" maxWidth="max-w-xl" onClose={onClose}>
      <div className="flex flex-col gap-4 min-h-[60dvh]">
        <div className="grid grid-cols-4 gap-2">
          {TABS.map(([id, name]) => (
            <Choice
              key={id}
              data-testid={`admin-tab-${id}`}
              selected={tab === id}
              onClick={() => {
                setTab(id);
                setPlayer(null);
              }}
            >
              {t(name)}
            </Choice>
          ))}
        </div>
        {player ? (
          <Player key={player} id={player} onBack={() => setPlayer(null)} />
        ) : tab === 'today' ? (
          <Today />
        ) : tab === 'reports' ? (
          <Reports onPlayer={setPlayer} />
        ) : tab === 'players' ? (
          <Players onPlayer={setPlayer} />
        ) : (
          <History />
        )}
      </div>
    </LobbyDialog>
  );
};
export default AdminPanel;
