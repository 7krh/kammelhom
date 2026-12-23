import React, { Suspense, useState } from 'react';
import { lazy } from '../../lazy';
import { Bot, Search, Wrench } from 'lucide-react';
import { stepAt } from '@kammelhom/engine';
import type { BoardRow, OnlineFailure, PlayedMatch, RankedMe, RankedOverview, RankedSkills, Season } from '@kammelhom/engine';
import { useApi, usePages } from '../../online/api';
import { RANK_NAMES, count, dayAndTime, explain, playerName, rankName, span, useNow } from '../../online/text';
import { levelName, nameOf, t } from '../../i18n';
import { Avatar, Choice } from '../lobby/LobbyParts';
import { COLUMN, Empty, Failed, Loading, PAGE, PageTitle, Spinner } from '../lobby/OnlineParts';
import { RankBadge } from './RankBadge';

const SeasonAdmin = lazy(() => import('./SeasonAdmin'));

interface RankedScreenProps {
  connected: boolean;
  admin: boolean;
  searching: boolean;
  onJoinQueue: () => Promise<OnlineFailure | null>;
  onLeaveQueue: () => void;
  /** Absent when signing in is not possible. */
  onSignIn?: () => void;
  onBack: () => void;
}

/** The first matches of a season decide the rank: one diamond each. */
const Placements: React.FC<{ me: RankedMe }> = ({ me }) => (
  <div className="flex flex-col items-center gap-3 text-center" data-testid="ranked-placements">
    <div className="flex gap-3.5" role="img" aria-label={t('{0} من {1}', me.games, me.games + me.placementsLeft)}>
      {Array.from({ length: me.games + me.placementsLeft }, (_, i) => (
        <span
          key={i}
          className={`w-5 h-5 rotate-45 rounded-[4px] border-2 border-[var(--line)] ${i < me.games ? 'bg-[#e3ac36]' : 'bg-[var(--night-900)]'}`}
        />
      ))}
    </div>
    <p className="mt-1 text-lg font-bold">{t('باقي {0} في التنافسي وتطلع رتبتك', count(me.placementsLeft, 'match'))}</p>
    <p className="text-sm font-semibold text-[#d9c7a4]">{t('رتبتك على حسب لعبك ونتايجك. الصكة اللي تطلع منها تنحسب خسارة.')}</p>
  </div>
);

/** My rank and how far the next step is. */
const Standing: React.FC<{ me: RankedMe }> = ({ me }) => {
  const isTop = stepAt(me.points) === null;
  const next = (Math.floor(me.points / 100) + 1) * 100;
  return (
    <div className="w-full short:w-auto short:flex-1 flex flex-col items-center gap-1">
      <div className="text-2xl font-bold leading-tight" data-testid="ranked-rank">
        {rankName(me.points)} {isTop && me.place && <bdi className="text-[#f0c662]">#{me.place}</bdi>}
      </div>
      <div className="text-base font-bold text-[#f0c662]">{count(me.points, 'point')}</div>
      {!isTop && (
        <div className="w-full max-w-64 mt-1.5">
          <div className="h-2.5 rounded-full bg-[var(--night-900)] overflow-hidden">
            <div className="h-full rounded-full bg-[#e3ac36]" style={{ width: `${me.points % 100}%` }} />
          </div>
          <p className="mt-1.5 text-center text-sm font-semibold text-[#d9c7a4]">
            {t('باقي {0} على {1}', count(next - me.points, 'point'), rankName(next))}
          </p>
        </div>
      )}
    </div>
  );
};

const Numbers: React.FC<{ me: RankedMe }> = ({ me }) => (
  <dl className="w-full grid grid-cols-3 text-center">
    {[
      [t('المركز'), me.place ?? '—'],
      [t('لعب'), me.games],
      [t('فوز'), me.wins],
    ].map(([label, value]) => (
      <div key={label} className="flex flex-col-reverse border-e border-[var(--night-400)] last:border-0">
        <dt className="text-xs font-semibold text-[#d9c7a4]">{label}</dt>
        <dd className="text-lg font-bold leading-tight">{value}</dd>
      </div>
    ))}
  </dl>
);

const boardRows = (page: { rows: BoardRow[] }) => page.rows;
const historyRows = (page: { matches: PlayedMatch[] }) => page.matches;

const More: React.FC<{ next?: string | number | null; loading: boolean; onMore: (after: string | number) => void }> = ({
  next,
  loading,
  onMore,
}) =>
  next === undefined || next === null ? null : (
    <button
      type="button"
      data-testid="load-more"
      disabled={loading}
      onClick={() => onMore(next)}
      className="btn-night h-11 mb-1 shrink-0 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
    >
      {loading && <Spinner />}
      {t('عرض المزيد')}
    </button>
  );

const BoardRows: React.FC<{ season: number }> = ({ season }) => {
  const board = usePages<{ rows: BoardRow[]; next?: string | number }, BoardRow>(`/ranked/board?season=${season}`, boardRows);
  if (!board.rows) return board.error ? <Failed error={board.error} onRetry={() => void board.load()} /> : <Loading />;
  if (board.rows.length === 0) return <Empty>{t('ما أحد طلعت رتبته في هذا الموسم')}</Empty>;
  return (
    <>
      <ol className="flex flex-col gap-1.5">
        {board.rows.map((r, i) => (
          <li key={i} data-me={r.me} className="online-row rounded-xl ps-1 pe-3 py-1.5 flex items-center gap-2.5">
            <span
              className={`w-9 text-center font-bold ${r.place <= 3 ? 'text-[#f0c662] text-lg' : 'text-[#d9c7a4]'}`}
            >
              {r.place}
            </span>
            <Avatar name={playerName(r.name)} url={r.avatarUrl} className="w-9 h-9 text-base" />
            <span className="flex-1 min-w-0 leading-tight">
              <span className="flex items-center gap-1.5 text-sm lg:text-base font-bold">
                {r.level && (
                  <span role="img" aria-label={t('كمبيوتر')} title={levelName(r.level)} className="shrink-0 text-[#d9c7a4]">
                    <Bot className="w-4 h-4" strokeWidth={2.6} />
                  </span>
                )}
                <bdi className="truncate">{r.level ? nameOf({ name: r.name, isBot: true }) : playerName(r.name)}</bdi>
              </span>
              <span className="text-xs font-semibold text-[#d9c7a4]">
                {r.games > 0 ? t('فاز {0} من {1}', r.wins, r.games) : t('ما لعب للحين')}
              </span>
            </span>
            <span className="text-base font-bold tabular-nums">{r.points}</span>
            <RankBadge rank={r.rank} />
            <span className="sr-only">{t(RANK_NAMES[r.rank])}</span>
          </li>
        ))}
      </ol>
      {board.error && <Failed error={board.error} onRetry={() => void board.load(board.next ?? undefined)} />}
      <More next={board.next} loading={board.loading} onMore={(after) => void board.load(after)} />
    </>
  );
};

/** The season that is running, or the last one that ran. Older ones can be picked. */
const Board: React.FC<{ current?: number }> = ({ current }) => {
  const { data, error, reload } = useApi<{ seasons: Season[] }>('/ranked/seasons');
  const [picked, setPicked] = useState<number>();
  const all = (data?.seasons ?? []).filter((s) => s.startsAt <= Date.now()).sort((a, b) => b.startsAt - a.startsAt);
  const shown = picked ?? current ?? all[0]?.id;
  if (shown === undefined) {
    if (!data) return error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />;
    return <Empty>{t('ما فيه مواسم')}</Empty>;
  }
  return (
    <>
      {all.length > 1 && (
        <select
          aria-label={t('الموسم')}
          data-testid="board-season"
          value={shown}
          onChange={(e) => setPicked(Number(e.target.value))}
          className="lobby-field h-11 shrink-0 rounded-xl px-3 text-sm font-bold"
        >
          {all.map((s) => (
            <option key={s.id} value={s.id}>
              {t(s.name)}
            </option>
          ))}
        </select>
      )}
      <BoardRows key={shown} season={shown} />
    </>
  );
};

const OUTCOMES: Record<PlayedMatch['outcome'], string> = {
  win: 'فوز',
  loss: 'خسارة',
  void: 'ملغاة',
  left: 'انسحاب',
};

const History: React.FC = () => {
  const list = usePages<{ matches: PlayedMatch[]; next?: string | number }, PlayedMatch>('/ranked/history', historyRows);
  if (!list.rows) return list.error ? <Failed error={list.error} onRetry={() => void list.load()} /> : <Loading />;
  if (list.rows.length === 0) return <Empty>{t('ما لعبت أي صكة تنافسية للحين')}</Empty>;
  return (
    <>
      <ul className="flex flex-col gap-1.5">
        {list.rows.map((m) => {
          const change = m.pointsAfter - m.pointsBefore;
          return (
            <li key={m.id} className="online-row rounded-xl px-3.5 py-2.5 flex items-center gap-3">
              <span
                aria-hidden="true"
                className={`w-3 h-3 rotate-45 rounded-[2px] shrink-0 ${m.outcome === 'win' ? 'bg-[#e3ac36]' : 'bg-[var(--night-900)]'}`}
              />
              <span className="flex-1 min-w-0 leading-tight">
                <span className="block text-base font-bold">{t(OUTCOMES[m.outcome])}</span>
                <span className="text-xs font-semibold text-[#d9c7a4]">
                  {dayAndTime(m.endedAt)}
                  {m.quality !== undefined && ` · ${t('جودة لعبك {0}%', m.quality)}`}
                </span>
              </span>
              <bdi dir="ltr" className={`text-lg font-bold ${change > 0 ? 'text-[#f0c662]' : ''}`}>
                {m.placement ? '' : change > 0 ? `+${change}` : change < 0 ? `−${-change}` : '0'}
              </bdi>
              <span className="min-w-11 text-end text-sm font-semibold text-[#d9c7a4] tabular-nums">
                {m.placement && m.pointsAfter === 0 ? t('تحديد الرتبة') : m.pointsAfter}
              </span>
            </li>
          );
        })}
      </ul>
      {list.error && <Failed error={list.error} onRetry={() => void list.load(list.next ?? undefined)} />}
      <More next={list.next} loading={list.loading} onMore={(after) => void list.load(after)} />
    </>
  );
};

/** What I am good at, in this season. */
const Skills: React.FC<{ skills: RankedSkills }> = ({ skills }) => (
  <div className="p-1.5 flex flex-col gap-2.5" data-testid="ranked-skills">
    {(
      [
        [t('اللعب'), skills.play],
        [t('مساعدة خويك'), skills.help],
        [t('الشراء'), skills.buy],
        [t('القيد'), skills.qayd],
      ] as const
    ).map(([label, value]) => (
      <div key={label} className="online-row rounded-xl px-3.5 py-3">
        <div className="flex justify-between text-base font-bold">
          <span>{label}</span>
          {value === null ? (
            <span className="text-sm font-semibold text-[#d9c7a4]">{t('العب أكثر')}</span>
          ) : (
            <span className="tabular-nums text-[#f0c662]">{value}%</span>
          )}
        </div>
        <div className="mt-2 h-2.5 rounded-full bg-[var(--night-900)] overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-[#e3ac36]" style={{ width: `${value ?? 0}%` }} />
        </div>
      </div>
    ))}
    {skills.best !== null && (
      <p className="mt-1 text-center text-base font-bold">{t('أفضل صكة لك: {0}%', skills.best)}</p>
    )}
  </div>
);

/** Every rank and where it starts, best first. */
const Ranks: React.FC<{ lines: RankedOverview['lines']; mine: RankedMe | null }> = ({ lines, mine }) => (
  <ul className="flex flex-col gap-1.5">
    {[...lines].reverse().map((l, i) => (
      <li key={l.rank} data-me={mine?.rank === l.rank} className="online-row rounded-xl px-3.5 py-2 flex items-center gap-4">
        <RankBadge rank={l.rank} className="w-12 h-12" />
        <span className="flex-1 text-base font-bold">{t(RANK_NAMES[l.rank])}</span>
        <span className="text-sm font-bold text-[#d9c7a4]">
          {i === lines.length - 1 && lines[1]
            ? t('أقل من {0}', count(lines[1].from, 'point'))
            : t('من {0}', count(l.from, 'point'))}
        </span>
      </li>
    ))}
  </ul>
);

const RankedScreen: React.FC<RankedScreenProps> = ({
  connected,
  admin,
  searching,
  onJoinQueue,
  onLeaveQueue,
  onSignIn,
  onBack,
}) => {
  const { data, error, reload } = useApi<RankedOverview>('/ranked');
  const [tab, setTab] = useState<'board' | 'history' | 'skills' | 'ranks'>('board');
  const [refused, setRefused] = useState<OnlineFailure | null>(null);
  const [joining, setJoining] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const now = useNow();

  const season = data?.season ?? null;
  const reason = refused ?? data?.cannotPlay ?? null;
  // A cooldown that ran out while the page is open no longer stops anyone
  const blocked = reason && !(reason.retryAt && reason.retryAt <= now) ? reason : null;
  // Pressing again may work: the server, not the page, decides these
  const stops = blocked && !(refused && ['UNAVAILABLE', 'LIMIT', 'IN_MATCH'].includes(refused.code));

  const search = async () => {
    setJoining(true);
    setRefused(await onJoinQueue());
    setJoining(false);
  };

  return (
    <main className={PAGE} data-testid="ranked-screen">
      <section className={COLUMN}>
        <PageTitle title={t('اللعب التنافسي')} onBack={onBack}>
          {admin && (
            <button
              type="button"
              data-testid="season-admin"
              onClick={() => setShowAdmin(true)}
              aria-label={t('إدارة المواسم')}
              className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer"
            >
              <Wrench className="w-5 h-5" />
            </button>
          )}
        </PageTitle>
        {!data ? (
          error ? <Failed error={error} onRetry={() => void reload()} /> : <Loading />
        ) : !season ? (
          <Empty>{t('ما فيه موسم شغال الحين')}</Empty>
        ) : (
          <>
            <div className="flex-1 min-h-0 lobby-scroll p-4 lg:p-5 short:p-3 flex flex-col gap-4 short:gap-2">
              <div
                className={`text-center leading-snug short:flex-wrap short:justify-center short:gap-x-3 ${blocked ? 'short:hidden' : 'short:flex'}`}
              >
                <div className="text-base font-bold">
                  <bdi>{t(season.name)}</bdi>
                  {season.test && (
                    <span className="ms-2 px-2 py-0.5 rounded-md bg-[var(--night-900)] text-xs font-bold text-[#f0c662]">
                      {t('تجريبي')}
                    </span>
                  )}
                </div>
                <div className="text-sm font-semibold text-[#d9c7a4]">
                  {season.startsAt > now
                    ? t('يبدأ بعد {0}', span(season.startsAt - now))
                    : season.endsAt > now
                      ? t('باقي {0}', span(season.endsAt - now))
                      : t('انتهى')}
                </div>
              </div>

              <div className="flex-1 shrink-0 flex flex-col short:flex-row items-center short:items-start justify-center gap-3">
                <RankBadge rank={data.me?.rank ?? null} className="w-28 h-28 lg:w-36 lg:h-36 short:w-16 short:h-16" />
                {!data.me ? (
                  <p className="text-base font-semibold text-center">{t('العب واجمع نقاط، وارتفع من رتبة لرتبة')}</p>
                ) : data.me.placementsLeft > 0 ? (
                  <Placements me={data.me} />
                ) : (
                  <Standing me={data.me} />
                )}
              </div>
              {data.me && data.me.games > 0 && <Numbers me={data.me} />}
            </div>
            <div className="shrink-0 p-4 pt-1 lg:p-5 lg:pt-1 flex flex-col gap-2.5 mb-1 short:pb-3">
              {!searching && blocked && (
                <p role="status" data-testid="ranked-blocked" className="text-center text-sm font-bold text-[#f0c662] leading-relaxed">
                  {explain(blocked)}
                  {blocked.code === 'RANKED_CLOSED' && data.opensAt && (
                    <span className="block text-[#f8ebcf]">{t('يفتح {0}', dayAndTime(data.opensAt))}</span>
                  )}
                </p>
              )}
              {searching ? (
                <button
                  // On a low screen the bar above already has this button and there is no room for two
                  type="button"
                  data-testid="ranked-cancel"
                  onClick={onLeaveQueue}
                  className="btn-sand h-16 short:hidden shrink-0 rounded-2xl text-xl font-bold cursor-pointer"
                >
                  {t('إلغاء البحث')}
                </button>
              ) : blocked?.code === 'SIGN_IN_REQUIRED' ? (
                onSignIn && (
                  <button
                    type="button"
                    data-testid="ranked-signin"
                    onClick={onSignIn}
                    className="btn-go h-16 short:h-12 shrink-0 rounded-2xl text-xl font-bold cursor-pointer"
                  >
                    {t('تسجيل الدخول')}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  data-testid="ranked-join"
                  disabled={!connected || joining || Boolean(stops)}
                  onClick={() => void search()}
                  className="btn-go h-16 short:h-12 shrink-0 rounded-2xl text-xl font-bold flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  {joining ? <Spinner /> : <Search className="w-6 h-6" />}
                  {t('ابحث عن صكة')}
                </button>
              )}
            </div>
          </>
        )}
      </section>

      <section className={`${COLUMN} min-h-[420px] ${!data && error ? 'hidden' : ''}`}>
        <div className="p-2.5 lg:px-4 shrink-0 border-b-2 border-[var(--line)] bg-[var(--night-600)]">
          <div className="lobby-tabs">
            <Choice data-testid="ranked-tab-board" selected={tab === 'board'} onClick={() => setTab('board')}>
              {t('المتصدرين')}
            </Choice>
            <Choice data-testid="ranked-tab-history" selected={tab === 'history'} onClick={() => setTab('history')}>
              {t('صكاتي')}
            </Choice>
            <Choice data-testid="ranked-tab-skills" selected={tab === 'skills'} onClick={() => setTab('skills')}>
              {t('مستواي')}
            </Choice>
            <Choice data-testid="ranked-tab-ranks" selected={tab === 'ranks'} onClick={() => setTab('ranks')}>
              {t('الرتب')}
            </Choice>
          </div>
        </div>
        <div className="flex-1 min-h-0 lobby-scroll bg-black/20 p-2.5 lg:p-4 flex flex-col gap-2.5">
          {!data ? (
            <Loading />
          ) : tab === 'ranks' ? (
            <Ranks lines={data.lines} mine={data.me} />
          ) : tab === 'skills' && data.me ? (
            <Skills skills={data.me.skills} />
          ) : tab === 'history' || tab === 'skills' ? (
            data.cannotPlay?.code === 'SIGN_IN_REQUIRED' ? (
              <Empty>{t('سجّل دخولك عشان تشوف صكاتك')}</Empty>
            ) : (
              <History />
            )
          ) : (
            <Board current={season?.id} />
          )}
        </div>
      </section>

      {showAdmin && (
        <Suspense>
          <SeasonAdmin
            onClose={() => {
              setShowAdmin(false);
              void reload();
            }}
          />
        </Suspense>
      )}
    </main>
  );
};
export default RankedScreen;
