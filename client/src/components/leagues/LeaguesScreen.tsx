import React, { useEffect, useState } from 'react';
import { Clock, Copy, Crown, Play, Plus, Settings, Users } from '../Icons';
import type { League, LeagueMatch, LeagueRow } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { count, day, dayAndTime, playerName, span, useNow } from '../../online/text';
import type { JoinParams, PublicRoomSummary } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { Avatar } from '../lobby/LobbyParts';
import { Resting } from '../lobby/Resting';
import {
  COLUMN,
  ConfirmDialog,
  Failed,
  LABEL,
  Loading,
  PAGE,
  PageTitle,
  Problem,
  useAction,
} from '../lobby/OnlineParts';
import { LeagueCup, useCupInHead } from './LeagueCup';
import { LeagueForm } from './LeagueForm';
import { LeagueManage } from './LeagueManage';
import '../../styles/leagues.css';

interface LeaguesScreenProps {
  connected: boolean;
  rooms: PublicRoomSummary[];
  onWatchLeague: (leagueId: string) => void;
  onJoinTable: (where: Pick<JoinParams, 'leagueId' | 'roomId'>) => void;
  /** Absent when signing in is not possible. */
  onSignIn?: () => void;
  onNotify: (text: string) => void;
  onBack: () => void;
}

const FLAGS = ['red', 'blue', 'green', 'black', 'sand', 'camel'];
/** The banner of a league: always the same one, for everybody in it. */
const flagOf = (id: string) => [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % FLAGS.length;
const flagStyle = (id: string, i = 0) => ({ '--flag': flagOf(id), '--i': i }) as React.CSSProperties;

/** When it starts, how long is left, or that it ended. */
const When: React.FC<{ league: League }> = ({ league }) => {
  const now = useNow();
  if (league.status === 'ended' || league.endsAt <= now) return <>{t('انتهى {0}', day(league.endsAt))}</>;
  if (league.startsAt > now) return <>{t('يبدأ بعد {0}', span(league.startsAt - now))}</>;
  return <>{t('باقي {0}', span(league.endsAt - now))}</>;
};

const NoLeague: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="league-none flex-1 min-h-40 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm lg:text-base font-semibold text-[#d9c7a4]">
    <div className="h-10" />
    {children}
  </div>
);

const Pair: React.FC<{ names: [string, string] }> = ({ names }) => (
  <span className="block truncate">
    <bdi>{playerName(names[0])}</bdi> + <bdi>{playerName(names[1])}</bdi>
  </span>
);

const LeaguePage: React.FC<LeaguesScreenProps & { id: string }> = ({ id, connected, rooms, onWatchLeague, onJoinTable, onNotify, onBack }) => {
  const { data, error, reload } = useApi<{ league: League; rows: LeagueRow[]; matches: LeagueMatch[] }>(`/leagues/${id}`);
  const [managing, setManaging] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const league = data?.league;
  const cupInHead = useCupInHead();
  useEffect(() => onWatchLeague(id), [id]);
  const tables = rooms.filter((r) => r.contest?.kind === 'league' && r.contest.leagueId === id);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(league!.code);
      onNotify('تم نسخ كود الدوري');
    } catch {
      // The code is on the screen and can be selected
    }
  };

  return (
    <main className={`league-page ${PAGE}`} style={flagStyle(id)} data-testid="league-page">
      <section className={COLUMN}>
        <PageTitle title={league?.name ?? t('الدوريات')} onBack={onBack}>
          <span className="league-flag-room" aria-hidden="true">
            <i className="league-flag" />
          </span>
          {league?.mine && (
            <button
              type="button"
              data-testid="league-manage"
              aria-label={t('إدارة الدوري')}
              onClick={() => setManaging(true)}
              className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer"
            >
              <Settings className="w-5 h-5" />
            </button>
          )}
        </PageTitle>
        {!data || !league ? (
          error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />
        ) : (
          <>
            <div className="flex-1 min-h-0 lobby-scroll p-4 lg:p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm font-semibold text-[#d9c7a4]">
                <span className="flex items-center gap-1.5">
                  <Crown className="w-4 h-4" />
                  <bdi>{playerName(league.ownerName)}</bdi>
                </span>
                <span className="flex items-center gap-1.5">
                  <Users className="w-4 h-4" />
                  <bdi dir="ltr">
                    {league.members}/{league.maxMembers}
                  </bdi>
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  <When league={league} />
                </span>
              </div>

              {league.status !== 'ended' && (
                <div>
                  <div className={`${LABEL} mb-1.5`}>{t('كود الدخول، أرسله لأصحابك')}</div>
                  <div className="flex gap-2">
                    <output
                      dir="ltr"
                      data-testid="league-code"
                      className="league-code lobby-field select-all flex-1 min-w-0 h-12 rounded-xl flex items-center justify-center text-xl font-bold tracking-[0.15em]"
                    >
                      {league.code}
                    </output>
                    <button
                      type="button"
                      onClick={() => void copy()}
                      className="btn-sand h-12 px-4 rounded-xl text-sm font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      {t('نسخ')}
                    </button>
                  </div>
                </div>
              )}

              <dl className="grid grid-cols-3 text-center league-groove rounded-xl py-2.5">
                {[
                  [t('الفوز'), league.points.win],
                  [t('الخسارة'), league.points.loss],
                  [t('كل كبوت'), league.points.kabootBonus],
                ].map(([label, value]) => (
                  <div key={label} className="flex flex-col-reverse border-e border-[var(--night-400)] last:border-0">
                    <dt className="text-xs font-semibold text-[#d9c7a4]">{label}</dt>
                    <dd className="text-lg font-bold leading-tight">
                      <bdi dir="ltr">{Number(value) > 0 ? `+${value}` : value}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>

              {league.status === 'ended' && !cupInHead && <LeagueCup leagueId={league.id} rows={data.rows} />}

              {tables.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <h3 className={LABEL}>{t('جلسات مفتوحة')}</h3>
                  {tables.map((r) => (
                    <div key={r.roomId} className="online-row rounded-xl px-3.5 py-1.5 flex items-center gap-3">
                      <bdi className="flex-1 min-w-0 text-base font-bold truncate">{r.hostName}</bdi>
                      <bdi dir="ltr" className="text-sm font-bold text-[#d9c7a4]">
                        {r.playerCount}/4
                      </bdi>
                      <button
                        type="button"
                        disabled={!connected || r.playerCount >= 4}
                        onClick={() => onJoinTable({ roomId: r.roomId, leagueId: id })}
                        className="btn-sand h-11 px-4 rounded-xl text-sm font-bold cursor-pointer"
                      >
                        {t('انضمام')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {league.status !== 'ended' && (
                <div className="league-banner hidden lg:block" aria-hidden="true">
                  <i style={{ backgroundImage: `url('assets/look/league-${FLAGS[flagOf(id)]}.webp')` }} />
                </div>
              )}

              <div className="mt-auto flex flex-col items-center gap-1 text-center">
                {league.status === 'active' && (
                  <p className="text-sm font-semibold text-[#d9c7a4]">{t('تنحسب الصكة إذا كان الأربعة كلهم في الدوري')}</p>
                )}
                <button
                  type="button"
                  data-testid="league-leave"
                  onClick={() => setLeaving(true)}
                  className="lobby-quiet h-11 px-4 rounded-xl text-sm font-bold underline underline-offset-4 cursor-pointer"
                >
                  {t('الخروج من الدوري')}
                </button>
              </div>
            </div>
            {league.status === 'active' && (
              <div className="shrink-0 px-4 pb-5 lg:px-5 flex flex-col gap-2 short:pb-3.5">
                <Resting />
                <button
                  type="button"
                  data-testid="league-open-table"
                  disabled={!connected}
                  onClick={() => onJoinTable({ leagueId: id })}
                  className="btn-go h-16 short:h-12 rounded-2xl text-xl font-bold flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Play className="w-6 h-6 fill-current" />
                  {t('افتح جلسة')}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <section className={`${COLUMN} min-h-[420px]`}>
        <h3 className="px-4 lg:px-5 min-h-14 flex items-center text-lg font-bold shrink-0 border-b-2 border-[var(--line)] bg-[var(--night-600)]">
          {t('الترتيب')}
        </h3>
        {data && league?.status === 'ended' && cupInHead && <LeagueCup leagueId={league.id} rows={data.rows} inHead />}
        <div className="flex-1 min-h-0 lobby-scroll bg-black/20 p-2.5 lg:p-4 flex flex-col gap-4">
          {!data ? (
            !error && <Loading />
          ) : (
            <>
              <table className="league-table online-table w-full text-center font-bold" data-testid="league-standings">
                <thead>
                  <tr className="text-xs text-[#d9c7a4]">
                    <th className="w-9">
                      <span className="sr-only">{t('المركز')}</span>
                    </th>
                    <th className="text-start">{t('لاعب')}</th>
                    <th className="w-10">{t('لعب')}</th>
                    <th className="w-10">{t('فوز')}</th>
                    <th className="w-12">{t('كبوت')}</th>
                    <th className="w-12">{t('نقاط')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.memberId} data-me={r.me} data-place={r.played > 0 ? r.place : undefined} className="online-row">
                      <td className={r.place <= 3 && r.played > 0 ? 'league-place text-lg' : 'text-[#d9c7a4]'}>{r.place}</td>
                      <td className="text-start">
                        <span className="flex items-center gap-2 min-w-0">
                          <Avatar name={playerName(r.name)} url={r.avatarUrl} className="w-8 h-8 text-sm" />
                          <bdi className={`truncate ${r.name ? '' : 'font-semibold text-[#d9c7a4]'}`}>{playerName(r.name)}</bdi>
                        </span>
                      </td>
                      <td>{r.played}</td>
                      <td>{r.wins}</td>
                      <td>{r.kaboots}</td>
                      <td className="text-lg">
                        <bdi dir="ltr">{r.points}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div>
                <h3 className="text-base font-bold mb-2 px-1">{t('آخر الصكات')}</h3>
                {data.matches.length === 0 ? (
                  <p className="px-1 text-sm font-semibold text-[#d9c7a4]">{t('ما انلعبت أي صكة في هذا الدوري للحين')}</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {data.matches.map((m, i) => (
                      <li key={`${m.endedAt}-${i}`} className="online-row rounded-xl px-3.5 py-2.5 flex items-center gap-3">
                        <div className="flex-1 min-w-0 text-sm lg:text-base leading-relaxed">
                          <span className="block font-bold">
                            <Pair names={m.winners} />
                          </span>
                          <span className="block font-semibold text-[#d9c7a4]">
                            <Pair names={m.losers} />
                          </span>
                          <span className="text-xs font-semibold text-[#bba988]">{dayAndTime(m.endedAt)}</span>
                        </div>
                        <div className="league-score text-center font-bold leading-relaxed self-start">
                          <div className="text-lg text-[#f0c662] leading-normal">{m.score[0]}</div>
                          <div className="text-[#d9c7a4]">{m.score[1]}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {managing && data && (
        <LeagueManage
          league={data.league}
          rows={data.rows}
          onClose={() => setManaging(false)}
          onDeleted={onBack}
          onChanged={() => {
            setManaging(false);
            void reload();
          }}
        />
      )}
      {leaving && league && (
        <ConfirmDialog
          title={t('الخروج من الدوري')}
          confirm={t('اخرج')}
          request={() => api('POST', `/leagues/${id}/leave`)}
          onClose={() => setLeaving(false)}
          onDone={onBack}
        >
          <p>
            {!league.mine
              ? t('بتختفي نتايجك من الترتيب. لو رجعت بالكود ترجع معك.')
              : league.members > 1
                ? t('بتختفي نتايجك من الترتيب، والإدارة تروح لأقدم لاعب في الدوري.')
                : t('ما فيه غيرك في الدوري، فإذا طلعت ينحذف.')}
          </p>
        </ConfirmDialog>
      )}
    </main>
  );
};

/** Seasons players make for their friends. */
const LeaguesScreen: React.FC<LeaguesScreenProps> = (props) => {
  const { onSignIn, onBack } = props;
  const { data, error, reload } = useApi<{ leagues: League[] }>('/leagues');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState('');
  const joining = useAction();

  if (open) {
    return (
      <LeaguePage
        {...props}
        id={open}
        onBack={() => {
          setOpen(null);
          void reload();
        }}
      />
    );
  }

  const signedOut = error?.code === 'SIGN_IN_REQUIRED';
  return (
    <main className={PAGE} data-testid="leagues-screen">
      <section className={COLUMN}>
        <PageTitle title={t('الدوريات')} onBack={onBack} />
        <div className="flex-1 min-h-0 lobby-scroll p-4 lg:p-5 short:py-2.5 flex flex-col gap-5 short:gap-2.5">
          <p className="text-base short:text-sm font-semibold leading-relaxed">
            {t('سوّ دوري خاص لك ولأصحابك: موسم بمدته ونقاطه وترتيبه، وما يأثر على رتبتك.')}
          </p>
          <div className="league-podium hidden lg:block w-full my-auto" aria-hidden="true" />
          {!signedOut && (
            <>
              <button
                type="button"
                data-testid="league-new"
                disabled={!data}
                onClick={() => setCreating(true)}
                className="btn-go h-16 short:h-14 shrink-0 rounded-2xl text-xl font-bold flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <Plus className="w-6 h-6" />
                {t('دوري جديد')}
              </button>
              <form
                className="flex flex-col gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const done = await joining.run(api<{ league: League }>('POST', '/leagues/join', { code: code.trim() }));
                  if (!done) return;
                  setCode('');
                  setOpen(done.league.id);
                }}
              >
                <div className="flex gap-2">
                  <input
                    dir="ltr"
                    data-testid="league-code-input"
                    autoComplete="off"
                    autoCapitalize="characters"
                    value={code}
                    maxLength={12}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder={t('كود الدوري')}
                    aria-label={t('كود الدوري')}
                    className="lobby-field select-text flex-1 min-w-0 h-12 rounded-xl px-3 text-base font-bold text-center"
                  />
                  <button
                    type="submit"
                    data-testid="league-join"
                    disabled={joining.busy || !code.trim()}
                    className="btn-sand h-12 px-5 rounded-xl text-sm font-bold cursor-pointer"
                  >
                    {t('انضمام')}
                  </button>
                </div>
                <Problem error={joining.error} />
              </form>
            </>
          )}
        </div>
      </section>

      <section className={`${COLUMN} min-h-[300px]`}>
        <h3 className="px-4 lg:px-5 min-h-14 flex items-center text-lg font-bold shrink-0 border-b-2 border-[var(--line)] bg-[var(--night-600)]">
          {t('دورياتي')}
        </h3>
        <div className="flex-1 min-h-0 lobby-scroll bg-black/20 p-2.5 lg:p-4 flex flex-col gap-2">
          {signedOut ? (
            <NoLeague>
              {t('سجّل دخولك عشان تسوي دوري أو تنضم لواحد')}
              {onSignIn && (
                <button type="button" onClick={onSignIn} className="btn-go h-12 px-6 rounded-xl text-base font-bold cursor-pointer">
                  {t('تسجيل الدخول')}
                </button>
              )}
            </NoLeague>
          ) : !data ? (
            error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />
          ) : data.leagues.length === 0 ? (
            <NoLeague>{t('ما أنت في أي دوري للحين')}</NoLeague>
          ) : (
            data.leagues.map((l, i) => (
              <button
                key={l.id}
                type="button"
                data-testid={`league-${l.id}`}
                onClick={() => setOpen(l.id)}
                className="online-row lobby-switch rounded-xl px-4 py-3 text-start flex items-center gap-3 cursor-pointer"
              >
                <i className="league-flag" data-status={l.status} style={flagStyle(l.id, i)} aria-hidden="true" />
                <span className="flex-1 min-w-0 leading-snug">
                  <bdi className="block text-base font-bold truncate">{l.name}</bdi>
                  <span className="block text-sm font-semibold text-[#d9c7a4] truncate">
                    <When league={l} /> · {l.mine ? t('أنت المسؤول') : playerName(l.ownerName)}
                  </span>
                </span>
                <span className="text-sm font-bold text-[#d9c7a4]">{count(l.members, 'player')}</span>
              </button>
            ))
          )}
        </div>
      </section>

      {creating && (
        <LeagueForm
          onClose={() => setCreating(false)}
          onCreated={(league) => {
            setCreating(false);
            setOpen(league.id);
          }}
        />
      )}
    </main>
  );
};
export default LeaguesScreen;
