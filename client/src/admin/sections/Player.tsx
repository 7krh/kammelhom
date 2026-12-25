import React, { useState } from 'react';
import { FOREVER, WARNINGS_FULL, type AdminAction, type AdminLogLine, type AdminMatches, type AdminPlayer, type EarlierReport, type PlayedMatch } from '@kammelhom/engine';
import { api, useApi, usePages } from '../../online/api';
import { count, day, dayAndTime, playerName } from '../../online/text';
import { t } from '../../i18n';
import { METHOD_NAMES } from '../../components/account/SignIn';
import {
  Avatar, Button, Card, ConfirmBox, DAY, Failed, KIND_NAMES, ROLE_NAMES, Field, Loading, More, Page, Problem, QUIET, RoleMark, showDone, useAction, useStaff,
} from '../ui';
import { NeedsServer, useLive } from '../live';
import { href } from '../route';
import { PlayerMore } from './PlayerMore';
import { PlayerNetworks } from './Signs';
import { ReadyReplies } from './ReadyReplies';
import { pastList } from '../gameList';
import { LogLines, nameIn } from './History';
import { BanForGood, EarlierReports, Facts, isBelow, running, untilOf } from './Report';
import '../english/sections';

type Timed = Extract<AdminAction, { until: number }>['action'];

const HOUR = 3_600_000;
export const LENGTHS = [
  ['ساعة', HOUR],
  ['يوم', DAY],
  ['3 أيام', 3 * DAY],
  ['أسبوع', 7 * DAY],
  ['شهر', 30 * DAY],
  ['للأبد', FOREVER],
] as const;

const PENALTIES: { action: Timed; name: string; key: 'bannedUntil' | 'mutedUntil' | 'rankedBannedUntil' }[] = [
  { action: 'ban', name: 'إيقاف', key: 'bannedUntil' },
  { action: 'mute', name: 'منع كتابة', key: 'mutedUntil' },
  { action: 'rankedBan', name: 'منع من التنافسي', key: 'rankedBannedUntil' },
];

type Act = (what: AdminAction) => ReturnType<typeof api>;

const Actions: React.FC<{ player: AdminPlayer; onChanged: () => void }> = ({ player, onChanged }) => {
  const { busy, error, run } = useAction();
  const { offline } = useLive();
  const [forever, setForever] = useState<Timed | null>(null);
  const [asking, setAsking] = useState<'rename' | 'signOut' | 'kick' | 'hidePicture' | null>(null);
  const [name, setName] = useState(player.name);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [unread, setUnread] = useState(false);
  const send: Act = (what) => api('POST', `/admin/players/${encodeURIComponent(player.id)}`, what);
  const act = async (what: AdminAction) => {
    const answer = await run(send(what));
    if (answer) onChanged();
    return answer;
  };
  const write = async (action: 'tell' | 'warn') => {
    const answer = await send({ action, text: message.trim() });
    setUnread(!answer.ok && answer.code === 'ALREADY_DONE');
    if (!answer.ok) return answer.code === 'ALREADY_DONE' ? undefined : void run(Promise.resolve(answer));
    setMessage('');
    showDone(action === 'warn' ? t('انرسل الإنذار') : t('انرسلت الرسالة'));
    onChanged();
  };
  const why = reason.trim() || undefined;
  const punish = async (action: Timed, until: number) => {
    if (await act({ action, until, reason: why })) setReason('');
  };
  const close = () => {
    setAsking(null);
    setForever(null);
  };
  const done = (text: string) => () => {
    close();
    showDone(text);
    onChanged();
  };
  const clean = name.trim();
  return (
    <>
      {player.playing && (
        <Card title={t('يلعب الحين: {0}', t(KIND_NAMES[player.playing]))}>
          <Button disabled={offline} onClick={() => setAsking('kick')}>{t('طلّعه من الجلسة')}</Button>
          <NeedsServer />
        </Card>
      )}
      <Card title={t('رسالة أو إنذار')}>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void write('tell');
          }}
        >
          <ReadyReplies onPick={setMessage} />
          <Field label={t('الرسالة')} hint={t('تطلع له في القائمة لين يسكّرها.')} lines={2} maxLength={300} value={message} onChange={setMessage} />
          <div className="grid grid-cols-2 gap-2">
            <Button type="submit" disabled={busy || !message.trim()}>{t('أرسلها رسالة')}</Button>
            <Button disabled={busy || !message.trim()} data-testid="admin-warn" onClick={() => void write('warn')}>{t('أرسلها إنذار')}</Button>
          </div>
        </form>
        {unread && <p role="alert" className="text-sm font-bold text-[#f0c662]">{t('ما قرأ آخر إنذار أو عقوبة للحين. انتظر لين يقرأها.')}</p>}
        <p className={QUIET}>{t('الإنذار ينحسب عليه 90 يوم.')}</p>
      </Card>
      <Card title={t('العقوبات')}>
        {(player.warnings?.length ?? 0) >= WARNINGS_FULL && (
          <p className="text-sm font-bold text-[#f0c662]">{t('وصل {0} إنذارات، يمكن حان وقت عقوبة.', player.warnings!.length)}</p>
        )}
        <ReadyReplies onPick={setReason} />
        <Field label={t('السبب (اختياري)')} hint={t('يشوفه اللاعب مع العقوبة.')} maxLength={200} value={reason} onChange={setReason} />
        {PENALTIES.map(({ action, name: label, key }) => {
          const until = running(player[key]);
          return (
            <div key={action} role="group" aria-label={t(label)} data-testid={`admin-${action}`} className="flex flex-col gap-2">
              <div className="text-base font-bold">
                {t(label)} {until && <span className="text-sm text-[#f0c662]">{until}</span>}
              </div>
              {until ? (
                <Button disabled={busy} onClick={() => void act({ action, until: 0 })}>{t('شيله عنه')}</Button>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {LENGTHS.map(([term, ms]) => (
                    <Button
                      key={term}
                      disabled={busy}
                      onClick={() => (ms === FOREVER ? setForever(action) : void punish(action, untilOf(ms)))}
                    >
                      {t(term)}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <p className={QUIET}>{t('الموقوف يكمّل صكته، وبعدها يلعب ضد الكمبيوتر بس.')}</p>
        <Problem error={error} />
      </Card>
      <Card title={t('الحساب')}>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setAsking('rename');
          }}
        >
          <Field label={t('اسمه في اللعبة')} className="flex-1" maxLength={24} autoComplete="off" value={name} onChange={setName} />
          <Button type="submit" disabled={!clean || clean === player.name} className="min-h-12">{t('غيّره')}</Button>
        </form>
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act({ action: 'note', text: note.trim() })) setNote('');
          }}
        >
          <Field label={t('ملاحظة')} hint={t('تشوفها الإدارة بس.')} lines={2} maxLength={300} value={note} onChange={setNote} />
          <Button type="submit" disabled={busy || !note.trim()} className="self-start">{t('احفظ الملاحظة')}</Button>
        </form>
        <Button disabled={busy} data-testid="admin-follow" onClick={() => void act({ action: player.followed ? 'unfollow' : 'follow' })}>
          {player.followed ? t('شيله من المتابعة') : t('حطه تحت المتابعة')}
        </Button>
        {player.pictureHidden ? (
          <Button disabled={busy} onClick={() => void act({ action: 'showPicture' })}>{t('اسمح له بصورة')}</Button>
        ) : (
          player.avatarUrl && <Button onClick={() => setAsking('hidePicture')}>{t('شيل صورته')}</Button>
        )}
        {/* A guest who is signed out can never come back */}
        {!player.guest && <Button onClick={() => setAsking('signOut')}>{t('طلّعه من كل أجهزته')}</Button>}
      </Card>
      {forever && forever !== 'ban' && (
        <ConfirmBox
          title={forever === 'mute' ? t('منع {0} من الكتابة للأبد؟', nameIn(player.name)) : t('منع {0} من التنافسي للأبد؟', nameIn(player.name))}
          verb={t('امنعه')}
          request={() => send({ action: forever, until: FOREVER, reason: why })}
          onDone={done(t('انمنع {0}', nameIn(player.name)))}
          onClose={close}
        >
          <p>{t('يبقى ممنوع لين تشيله عنه.')}</p>
        </ConfirmBox>
      )}
      {forever === 'ban' && (
        <BanForGood
          name={player.name}
          request={() => send({ action: 'ban', until: FOREVER, reason: why })}
          onDone={done(t('انوقف {0} {1}', nameIn(player.name), t('للأبد')))}
          onClose={close}
        />
      )}
      {asking === 'rename' && (
        <ConfirmBox
          title={t('تغيير اسم {0}؟', nameIn(player.name))}
          verb={t('غيّره')}
          request={() => send({ action: 'rename', name: clean })}
          onDone={done(t('تغيّر الاسم إلى {0}', nameIn(clean)))}
          onClose={close}
        >
          <p>{t('يصير اسمه {0} عند الكل.', nameIn(clean))}</p>
        </ConfirmBox>
      )}
      {asking === 'kick' && (
        <ConfirmBox
          title={t('تطليع {0} من الجلسة؟', nameIn(player.name))}
          verb={t('طلّعه')}
          disabled={offline}
          request={() => send({ action: 'kick' })}
          onDone={done(t('طلع {0} من الجلسة', nameIn(player.name)))}
          onClose={close}
        >
          <p>{t('كأنه انسحب: كمبيوتر يلعب مكانه، والتنافسي ينحسب عليه خسارة. ما يقدر يرجع لنفس الجلسة.')}</p>
          <NeedsServer />
        </ConfirmBox>
      )}
      {asking === 'hidePicture' && (
        <ConfirmBox
          title={t('تشيل صورة {0}؟', nameIn(player.name))}
          verb={t('شيلها')}
          request={() => send({ action: 'hidePicture' })}
          onDone={done(t('انشالت الصورة'))}
          onClose={close}
        >
          <p>{t('يطلع أول حرف من اسمه بدالها، حتى لو غيّر صورته في ديسكورد أو Google.')}</p>
        </ConfirmBox>
      )}
      {asking === 'signOut' && (
        <ConfirmBox
          title={t('تطليع {0} من كل أجهزته؟', nameIn(player.name))}
          verb={t('طلّعه')}
          request={() => send({ action: 'signOut' })}
          onDone={done(t('طلع {0} من كل أجهزته', nameIn(player.name)))}
          onClose={close}
        >
          <p>{t('لازم يسجّل دخوله من جديد في كل جهاز.')}</p>
        </ConfirmBox>
      )}
    </>
  );
};

const OUTCOMES: Record<PlayedMatch['outcome'], string> = { win: 'فوز', loss: 'خسارة', void: 'ملغاة', left: 'انسحاب' };
const matchesOf = (page: AdminMatches) => page.matches;

const Matches: React.FC<{ id: string }> = ({ id }) => {
  const { rows, next, error, loading, load } = usePages<AdminMatches, PlayedMatch>(`/admin/players/${encodeURIComponent(id)}/matches`, matchesOf);
  if (!rows) return error ? <Failed error={error} onRetry={() => void load()} /> : <Loading rows={2} />;
  if (rows.length === 0) return <p className={QUIET}>{t('ما لعب تنافسي للحين')}</p>;
  return (
    <>
      <ul className="flex flex-col gap-2">
        {rows.map((m) => (
          <li key={m.id} className="online-row rounded-xl px-3.5 py-2.5 flex items-center gap-3 leading-snug">
            <span className="flex-1 min-w-0">
              <span className="block text-base font-bold">{t(OUTCOMES[m.outcome])}</span>
              <span className={QUIET}>
                {dayAndTime(m.endedAt)}
                {m.quality !== undefined && ` · ${t('جودة لعبه {0}%', m.quality)}`}
              </span>
            </span>
            <bdi dir="ltr" className="text-base font-bold tabular-nums">
              {m.placement ? t('تحديد الرتبة') : `${m.pointsBefore} → ${m.pointsAfter}`}
            </bdi>
          </li>
        ))}
      </ul>
      <Problem error={error} />
      <More next={next} loading={loading} load={load} />
    </>
  );
};

/** Where the owner gives somebody a role. */
const Role: React.FC<{ player: AdminPlayer }> = ({ player }) => {
  const onDev = useStaff().site === 'dev';
  return (
    <Card title={t('صلاحية الإدارة')}>
      <p className={QUIET}>
        {player.role ? t('صلاحيته الحين: {0}', t(ROLE_NAMES[player.role])) : t('لاعب عادي، ما يقدر يفتح لوحة الإدارة.')}
      </p>
      {onDev ? (
        <p className="text-sm font-bold text-[#f0c662]">{t('تعطي الصلاحيات من الموقع الأصلي بس.')}</p>
      ) : (
        <Button kind="main" href={href('team', player.id)}>{player.role ? t('غيّر صلاحيته') : t('أعطه صلاحية')}</Button>
      )}
    </Card>
  );
};

const TABS = [['about', 'عنه'], ['games', 'صكاته'], ['act', 'تصرّف'], ['log', 'سجله']] as const;
type Tab = (typeof TABS)[number][0];

interface Loaded { player: AdminPlayer; log: AdminLogLine[]; reports: EarlierReport[] }

const Player: React.FC<{ id?: string }> = ({ id = '' }) => {
  const me = useStaff();
  const { can } = me;
  const { data, error, reload } = useApi<Loaded>(`/admin/players/${encodeURIComponent(id)}`);
  const [tab, setTab] = useState<Tab>('about');
  const player = data?.player;
  const mayAct = player && player.id !== me.id && isBelow(player.role, me.role);
  const again = () => void reload();
  return (
    <Page title={player ? playerName(player.name) : t('لاعب')} back={href('players')} onRefresh={reload}>
      {error && <Failed error={error} onRetry={again} />}
      {!data && !error && <Loading />}
      {data && player && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start" data-testid="admin-player">
          <Card className="lg:sticky lg:top-[76px]">
            <div className="flex items-center gap-3">
              <Avatar name={playerName(player.name)} url={player.avatarUrl} className="w-14 h-14 text-xl" />
              <span className="flex-1 min-w-0 leading-snug">
                <bdi className="block text-lg font-bold truncate">{playerName(player.name)}</bdi>
                <span className={QUIET}>
                  {player.online && <span className="adm-online" aria-hidden="true" />}
                  {player.playing ? t('يلعب الحين: {0}', t(KIND_NAMES[player.playing])) : player.online ? t('متصل الحين') : dayAndTime(player.lastSeenAt)}
                </span>
              </span>
              {player.role && <RoleMark role={player.role} />}
            </div>
            {player.room && can('watch') && <Button kind="main" href={href('games', player.room)}>{t('شاهد جلسته')}</Button>}
            {(player.followed || player.warnings || PENALTIES.some(({ key }) => running(player[key]))) && (
              <div className="flex flex-wrap gap-2">
                {player.followed && <span className="adm-mark" data-warn>{t('تحت المتابعة')}</span>}
                {player.warnings && <span className="adm-mark" data-warn>{t('إنذارات')}: {t('{0} من {1}', player.warnings.length, WARNINGS_FULL)}</span>}
                {PENALTIES.map(({ action, name, key }) =>
                  running(player[key]) ? <span key={action} className="adm-mark !whitespace-normal" data-warn>{t(name)} {running(player[key])}</span> : null
                )}
              </div>
            )}
            <Facts
              facts={[
                [t('الدخول'), player.guest ? t('ضيف') : player.methods.map((m) => t(METHOD_NAMES[m])).join(' · ')],
                [t('أول دخول'), day(player.createdAt)],
                [t('لعب'), count(player.stats.played, 'match')],
                [t('فاز وخسر'), <bdi key="wins" dir="ltr">{player.stats.wins} : {player.stats.losses}</bdi>],
              ]}
            />
            <div className="leading-snug">
              <div className={QUIET}>{t('رقمه')}</div>
              <code dir="ltr" className="block text-sm font-semibold select-all break-all rtl:text-right">{player.id}</code>
            </div>
          </Card>
          <div className="flex flex-col gap-4 min-w-0">
            <div role="group" aria-label={t('وش تبي تشوف؟')} className="grid grid-cols-4 gap-2">
              {TABS.map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tab === id}
                  data-testid={`admin-player-${id}`}
                  onClick={() => setTab(id)}
                  className={`${tab === id ? 'btn-sand' : 'btn-night'} min-h-11 px-1 rounded-xl text-sm font-bold cursor-pointer`}
                >
                  {t(name)}
                </button>
              ))}
            </div>
            {tab === 'about' && <PlayerMore player={player} mayAct={Boolean(mayAct)} onChanged={again} />}
            {tab === 'about' && can('networks') && <PlayerNetworks id={player.id} />}
            {tab === 'games' && (
              <>
                {can('pastGames') && (
                  <Button
                    kind="main"
                    href={href('games', 'past')}
                    onOpen={() => void Object.assign(pastList, { player: { id: player.id, name: player.name, avatarUrl: player.avatarUrl }, with: null, day: '', kind: '' })}
                  >
                    {t('شف كل صكاته مع الناس')}
                  </Button>
                )}
                <Card title={t('صكاته التنافسية')}><Matches id={player.id} /></Card>
              </>
            )}
            {tab === 'act' && (
              <div className="grid gap-4 xl:grid-cols-2 items-start">
                {mayAct ? (
                  // The name field starts again from a new name
                  <Actions key={player.name} player={player} onChanged={again} />
                ) : (
                  <p className="adm-card px-4 py-3 text-sm font-bold">
                    {player.id === me.id ? t('هذا أنت') : t('هذا من الإدارة، ما تقدر تغيّر عليه شيء')}
                  </p>
                )}
                {can('team') && player.id !== me.id && !player.guest && <Role player={player} />}
              </div>
            )}
            {tab === 'log' && (
              <>
                <Card title={t('البلاغات عنه')}><EarlierReports reports={data.reports} /></Card>
                <Card title={t('وش صار معه')}>
                  {data.log.length > 0 ? <LogLines lines={data.log} /> : <p className={QUIET}>{t('ما صار شيء للحين')}</p>}
                </Card>
              </>
            )}
          </div>
        </div>
      )}
    </Page>
  );
};
export default Player;
