import React, { useEffect, useState } from 'react';
import { MANY_PLAYERS } from '@kammelhom/engine';
import { Check } from 'lucide-react';
import type { AdminPlayer, AdminPlayers, PlayerFilter, PlayerSort } from '@kammelhom/engine';
import { usePages, useApi } from '../../online/api';
import { count, day, playerName, span } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, Button, Empty, Failed, Field, KIND_NAMES, Loading, More, Page, Problem, QUIET, RoleMark, Row, useEvery } from '../ui';
import { href } from '../route';
import { ManyPlayers } from './ManyPlayers';
import { playerList } from '../playerList';
import '../english/sections';

const SHOW: [PlayerFilter, string][] = [
  ['all', 'الكل'],
  ['online', 'متصلين الحين'],
  ['members', 'عندهم حساب'],
  ['guests', 'ضيوف'],
  ['banned', 'موقوفين'],
  ['muted', 'ممنوعين من الكتابة'],
  ['warned', 'عندهم إنذارات'],
  ['followed', 'تحت المتابعة'],
  ['team', 'الإدارة'],
];
const SORT: [PlayerSort, string][] = [
  ['seen', 'آخر دخول'],
  ['new', 'الأجدد'],
  ['played', 'الأكثر لعب'],
  ['name', 'الاسم'],
];
const DAY_MS = 86_400_000;
const playersOf = (page: AdminPlayers) => page.players;

/** What they do now, or when they were last here. */
function presence(p: AdminPlayer): string {
  if (p.playing) return t('يلعب الحين: {0}', t(KIND_NAMES[p.playing]));
  if (p.online) return t('متصل الحين');
  const ago = Date.now() - p.lastSeenAt;
  return ago < DAY_MS ? t('دخل قبل {0}', span(ago)) : t('آخر دخول {0}', day(p.lastSeenAt));
}

const Players: React.FC = () => {
  const [show, setShow] = useState(playerList.show);
  const [sort, setSort] = useState(playerList.sort);
  const [name, setName] = useState(playerList.name);
  const [asked, setAsked] = useState(name.trim());
  // Asks once the typing stops
  useEffect(() => {
    const id = window.setTimeout(() => setAsked(name.trim()), 350);
    return () => window.clearTimeout(id);
  }, [name]);
  useEffect(() => void Object.assign(playerList, { show, sort, name }), [show, sort, name]);

  /** Null: a press opens the player. They stay picked while the list changes. */
  const [picked, setPicked] = useState<AdminPlayer[] | null>(null);
  const pick = (p: AdminPlayer) =>
    setPicked((all) => {
      if (all?.some((o) => o.id === p.id)) return all.filter((o) => o.id !== p.id);
      return all && all.length < MANY_PLAYERS ? [...all, p] : all;
    });

  const path = `/admin/players?show=${show}&sort=${sort}&name=${encodeURIComponent(asked)}`;
  const { rows, next, error, loading, load } = usePages<AdminPlayers, AdminPlayer>(path, playersOf);
  const { data: numbers, reload: recount } = useApi<AdminPlayers>('/admin/players');
  useEvery(30_000, recount);

  return (
    <Page title={t('اللاعبين')} onRefresh={async () => void (await Promise.all([load(), recount()]))}
      action={!picked && <Button data-testid="admin-pick" onClick={() => setPicked([])}>{t('اختر أكثر من لاعب')}</Button>}
    >
      <div className="adm-card p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <Field
            label={t('ابحث بأي جزء من الاسم، أو برقم الحساب')}
            className="flex-1"
            type="search"
            autoComplete="off"
            maxLength={40}
            data-testid="admin-search"
            value={name}
            onChange={setName}
          />
          <label className="flex flex-col gap-1.5 text-sm font-bold text-[#d9c7a4]">
            {t('الترتيب')}
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as PlayerSort)}
              className="lobby-field h-12 sm:min-w-40 rounded-xl px-3.5 text-base font-semibold cursor-pointer"
            >
              {SORT.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
            </select>
          </label>
        </div>
        <div role="group" aria-label={t('مين تبي تشوف؟')} className="flex flex-wrap gap-2">
          {SHOW.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={show === id}
              data-testid={`admin-show-${id}`}
              onClick={() => setShow(id)}
              className={`${show === id ? 'btn-sand' : 'btn-night'} min-h-11 px-3.5 rounded-xl text-sm font-bold flex items-center gap-2 cursor-pointer`}
            >
              {t(label)}
              {numbers && <span className="tabular-nums">{numbers.counts[id]}</span>}
            </button>
          ))}
        </div>
      </div>
      {error && !rows && <Failed error={error} onRetry={() => void load()} />}
      {!rows && !error && <Loading rows={6} />}
      {rows && (
        <div className="adm-card p-2.5 flex flex-col gap-2" aria-busy={loading}>
          {rows.length === 0 && <Empty>{asked ? t('ما لقينا أحد بهذا الاسم') : t('ما فيه أحد هنا')}</Empty>}
          <div className="grid gap-2 xl:grid-cols-2">
            {rows.map((p) => {
              const isPicked = picked?.some((o) => o.id === p.id);
              const inside = (
                <>
                <Avatar name={playerName(p.name)} url={p.avatarUrl} />
                <span className="flex-1 min-w-0 leading-snug">
                  <bdi className="block text-base font-bold truncate">{playerName(p.name)}</bdi>
                  <span className={`${QUIET} block`}>
                    {p.online && <span className="adm-online" aria-hidden="true" />}
                    {presence(p)} · {p.guest ? t('ضيف') : t('عنده حساب')} · {count(p.stats.played, 'match')}
                  </span>
                </span>
                {(p.bannedUntil ?? 0) > Date.now() && <span className="adm-mark" data-warn>{t('موقوف')}</span>}
                {(p.mutedUntil ?? 0) > Date.now() && <span className="adm-mark">{t('ممنوع من الكتابة')}</span>}
                {p.followed && <span className="adm-mark">{t('تحت المتابعة')}</span>}
                {p.role && <RoleMark role={p.role} />}
                </>
              );
              return picked ? (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={isPicked}
                  data-testid="admin-found"
                  onClick={() => pick(p)}
                  className="adm-press adm-pick online-row w-full rounded-xl px-3.5 py-2.5 flex items-center gap-3 text-start min-w-0 cursor-pointer"
                >
                  <span className="adm-tick" aria-hidden="true">{isPicked && <Check className="w-4 h-4" />}</span>
                  {inside}
                </button>
              ) : (
                <Row key={p.id} testId="admin-found" href={href('players', p.id)}>{inside}</Row>
              );
            })}
          </div>
          <Problem error={error} />
          <More next={next} loading={loading} load={load} />
        </div>
      )}
      {picked && (
        <ManyPlayers
          picked={picked}
          onCancel={() => setPicked(null)}
          onDone={() => {
            setPicked(null);
            void load();
            void recount();
          }}
        />
      )}
    </Page>
  );
};
export default Players;
