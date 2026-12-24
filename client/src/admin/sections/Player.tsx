import React, { useState } from 'react';
import { FOREVER, type AdminAction, type AdminLogLine, type AdminMatches, type AdminPlayer, type EarlierReport, type PlayedMatch } from '@kammelhom/engine';
import { api, useApi, usePages } from '../../online/api';
import { count, day, dayAndTime, playerName } from '../../online/text';
import { t } from '../../i18n';
import { METHOD_NAMES } from '../../components/account/SignIn';
import {
  Avatar, Button, Card, ConfirmBox, Failed, Field, Loading, More, Page, Problem, QUIET, RoleMark, showDone, useAction, useStaff,
} from '../ui';
import { href } from '../route';
import { LogLines, nameIn } from './History';
import { BanForGood, EarlierReports, Facts, TERMS, isBelow, running, untilOf } from './Report';
import '../english/sections';

type Timed = Extract<AdminAction, { until: number }>['action'];

const PENALTIES: { action: Timed; name: string; key: 'bannedUntil' | 'mutedUntil' | 'rankedBannedUntil' }[] = [
  { action: 'ban', name: 'إيقاف', key: 'bannedUntil' },
  { action: 'mute', name: 'منع كتابة', key: 'mutedUntil' },
  { action: 'rankedBan', name: 'منع من التنافسي', key: 'rankedBannedUntil' },
];

type Act = (what: AdminAction) => ReturnType<typeof api>;

const Actions: React.FC<{ player: AdminPlayer; onChanged: () => void }> = ({ player, onChanged }) => {
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState<'forever' | 'rename' | 'signOut' | null>(null);
  const [name, setName] = useState(player.name);
  const [note, setNote] = useState('');
  const send: Act = (what) => api('POST', `/admin/players/${encodeURIComponent(player.id)}`, what);
  const act = async (what: AdminAction) => {
    const answer = await run(send(what));
    if (answer) onChanged();
    return answer;
  };
  const close = () => setAsking(null);
  const done = (text: string) => () => {
    close();
    showDone(text);
    onChanged();
  };
  const clean = name.trim();
  return (
    <>
      <Card title={t('العقوبات')}>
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
                  {TERMS.map(([term, ms]) => (
                    <Button
                      key={term}
                      disabled={busy}
                      onClick={() => (action === 'ban' && ms === FOREVER ? setAsking('forever') : void act({ action, until: untilOf(ms) }))}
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
        {/* A guest who is signed out can never come back */}
        {!player.guest && <Button onClick={() => setAsking('signOut')}>{t('طلّعه من كل أجهزته')}</Button>}
      </Card>
      {asking === 'forever' && (
        <BanForGood
          name={player.name}
          request={() => send({ action: 'ban', until: FOREVER })}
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

interface Loaded { player: AdminPlayer; log: AdminLogLine[]; reports: EarlierReport[] }

const Player: React.FC<{ id?: string }> = ({ id = '' }) => {
  const me = useStaff();
  const { data, error, reload } = useApi<Loaded>(`/admin/players/${encodeURIComponent(id)}`);
  const [isOpen, setIsOpen] = useState(false);
  const player = data?.player;
  const mayAct = player && player.id !== me.id && isBelow(player.role, me.role);
  return (
    <Page title={player ? playerName(player.name) : t('لاعب')} back={href('players')} onRefresh={reload}>
      {error && <Failed error={error} onRetry={() => void reload()} />}
      {!data && !error && <Loading />}
      {data && player && (
        <div className="grid gap-4 lg:grid-cols-2 items-start" data-testid="admin-player">
          <div className="flex flex-col gap-4 min-w-0">
            <Card>
              <div className="flex items-center gap-3">
                <Avatar name={playerName(player.name)} url={player.avatarUrl} className="w-14 h-14 text-xl" />
                <bdi className="flex-1 min-w-0 text-lg font-bold truncate">{playerName(player.name)}</bdi>
                {player.role && <RoleMark role={player.role} />}
              </div>
              <Facts
                facts={[
                  [t('الدخول'), player.guest ? t('ضيف') : player.methods.map((m) => t(METHOD_NAMES[m])).join(' · ')],
                  [t('أول دخول'), day(player.createdAt)],
                  [t('آخر دخول'), dayAndTime(player.lastSeenAt)],
                  [t('لعب'), count(player.stats.played, 'match')],
                  [t('فاز'), count(player.stats.wins, 'match')],
                  [t('خسر'), count(player.stats.losses, 'match')],
                  [t('موقوف'), running(player.bannedUntil)],
                  [t('ممنوع من الكتابة'), running(player.mutedUntil)],
                  [t('ممنوع من التنافسي'), running(player.rankedBannedUntil)],
                ]}
              />
              <div className="leading-snug">
                <div className={QUIET}>{t('رقمه')}</div>
                <code dir="ltr" className="block text-sm font-semibold select-all break-all rtl:text-right">{player.id}</code>
              </div>
            </Card>
            {mayAct ? (
              // The name field starts again from a new name
              <Actions key={player.name} player={player} onChanged={() => void reload()} />
            ) : (
              <p className="adm-card px-4 py-3 text-sm font-bold">
                {player.id === me.id ? t('هذا أنت') : t('هذا من الإدارة، ما تقدر تغيّر عليه شيء')}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-4 min-w-0">
            <Card title={t('البلاغات عنه')}><EarlierReports reports={data.reports} /></Card>
            <Card title={t('وش صار معه')}>
              {data.log.length > 0 ? <LogLines lines={data.log} /> : <p className={QUIET}>{t('ما صار شيء للحين')}</p>}
            </Card>
            <Card title={t('صكاته التنافسية')}>
              {isOpen ? <Matches id={player.id} /> : <Button onClick={() => setIsOpen(true)}>{t('اعرضها')}</Button>}
            </Card>
          </div>
        </div>
      )}
    </Page>
  );
};
export default Player;
