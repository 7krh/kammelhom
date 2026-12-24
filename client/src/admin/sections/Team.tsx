import React, { useState } from 'react';
import type { TeamCandidate, TeamChange, TeamMember } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { day, playerName } from '../../online/text';
import { t } from '../../i18n';
import { Avatar, Button, Card, ConfirmBox, Empty, Failed, Field, Loading, Page, QUIET, ROLE_NAMES, RoleMark, Row, showDone, useStaff } from '../ui';
import { go, href } from '../route';
import { playerList } from '../playerList';

type Role = TeamMember['role'];
const MAY: [Role, string][] = [
  ['tester', 'يشوف الأرقام وحالة السيرفرات، ويستخدم أدوات التجربة في موقع التجربة.'],
  ['moderator', 'يقرر في البلاغات، ويوقف أو يمنع الكتابة لين 7 أيام، ويشوف الجلسات.'],
  ['admin', 'كل شيء: اللاعبين والمواسم والموقع والسجل. إلا الفريق.'],
];

/** One person: what the role is tied to, and which role. */
const Member: React.FC<{ id: string }> = ({ id }) => {
  const { data, error, reload } = useApi<{ person: TeamCandidate }>(`/admin/team/find?id=${encodeURIComponent(id)}`);
  const [chosen, setChosen] = useState<Role | null>(null);
  const [asking, setAsking] = useState<TeamChange['role'] | undefined>();
  const person = data?.person;
  const name = person ? playerName(person.name) : '';
  const role = chosen ?? (person?.role === 'owner' ? null : (person?.role ?? null));
  return (
    <Page title={t('صلاحية')} back={href('team')} onRefresh={reload}>
      {error &&
        (error.code === 'NOT_FOUND' ? (
          <div className="adm-card">
            <Empty>
              {t('ما فيه حساب بهذا الرقم')}
              <Button kind="main" href={href('team')}>{t('رجوع')}</Button>
            </Empty>
          </div>
        ) : (
          <Failed error={error} onRetry={() => void reload()} />
        ))}
      {!person && !error && <Loading rows={2} />}
      {person && (
        <Card className="max-w-2xl">
          <div className="flex items-center gap-3">
            <Avatar name={name} url={person.avatarUrl} className="w-14 h-14 text-xl" />
            <div className="flex-1 min-w-0 leading-snug">
              <bdi className="block text-lg font-bold truncate">{name}</bdi>
              {person.login && (
                <span className={`${QUIET} block`}>
                  {person.login.method === 'google' ? 'Google' : t('ديسكورد')}: <bdi className="break-all">{person.login.label}</bdi>
                  <bdi dir="ltr" className="block break-all">{person.login.id}</bdi>
                </span>
              )}
            </div>
            {person.role && <RoleMark role={person.role} />}
          </div>
          {person.role === 'owner' ? (
            <p className={QUIET}>{t('هذا صاحب اللعبة، صلاحيته ما تتغير من هنا.')}</p>
          ) : !person.login && !person.role ? (
            <p className="text-sm font-bold text-[#f0c662]">{t('ما دخل بديسكورد أو Google للحين. خله يربط واحد منهم بحسابه أول.')}</p>
          ) : (
            <>
              {person.moved && (
                <p className="text-sm font-bold text-[#f0c662]">{t('غيّر طريقة دخوله بعد ما أخذ الصلاحية. اسأله، وشيله من الفريق قبل ما ترجعه.')}</p>
              )}
              {person.login && !person.moved && (
                <>
                  <p className={QUIET}>{t('تأكد إن هذا حسابه. الصلاحية تشتغل بس إذا دخل منه.')}</p>
                  <fieldset className="flex flex-col gap-2">
                    <legend className="text-sm font-bold text-[#d9c7a4] mb-1.5">{t('الصلاحية')}</legend>
                    {MAY.map(([r, may]) => (
                      <label key={r} className="online-row rounded-xl px-3.5 py-2.5 flex items-start gap-3 cursor-pointer">
                        <input type="radio" name="role" checked={role === r} onChange={() => setChosen(r)} className="mt-1 w-5 h-5 shrink-0 accent-[#eab43c]" />
                        <span className="leading-snug">
                          <span className="block text-base font-bold">{t(ROLE_NAMES[r])}</span>
                          <span className={QUIET}>{t(may)}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                </>
              )}
              <div className="flex flex-wrap gap-2.5">
                {person.login && !person.moved && (
                  <Button kind="main" disabled={!role || role === person.role} onClick={() => setAsking(role)}>
                    {person.role ? t('غيّر الصلاحية') : t('أضفه للفريق')}
                  </Button>
                )}
                {person.role && <Button onClick={() => setAsking(null)}>{t('شيله من الفريق')}</Button>}
              </div>
            </>
          )}
        </Card>
      )}
      {person && asking !== undefined && (
        <ConfirmBox
          title={asking ? t('تعطيه الصلاحية؟') : t('تشيله من الفريق؟')}
          verb={asking ? t('أعطه الصلاحية') : t('شيله من الفريق')}
          request={() => api('POST', '/admin/team', { id: person.id, role: asking, login: person.login?.id } satisfies TeamChange)}
          onDone={() => {
            showDone(asking ? t('{0} صار {1}', name, t(ROLE_NAMES[asking])) : t('{0} طلع من الفريق', name));
            go('team');
          }}
          onClose={() => setAsking(undefined)}
        >
          <p>
            {asking
              ? t('{0} يصير {1}. {2}', name, t(ROLE_NAMES[asking]), t(MAY.find(([r]) => r === asking)![1]))
              : t('{0} ما يقدر يفتح لوحة الإدارة بعدها.', name)}
          </p>
        </ConfirmBox>
      )}
    </Page>
  );
};

const showMembers = () => void Object.assign(playerList, { show: 'members', name: '' });

/** Why the owner is the owner, and how others get in. */
const HowItWorks: React.FC = () => {
  const me = useStaff();
  return (
    <Card title={t('كيف تشتغل الصلاحيات؟')}>
      <p className="text-base font-semibold leading-relaxed">
        {t('أنت المالك لأن حساب دخولك مكتوب في إعدادات اللعبة على GitHub. ما أحد يقدر ياخذها منك أو يعطيها من هنا.')}
      </p>
      {me.login && <code dir="ltr" className="block text-sm font-semibold break-all select-all rtl:text-right">{me.login}</code>}
      <ul className="flex flex-col gap-2">
        {[...MAY].reverse().map(([role, may]) => (
          <li key={role} className="online-row rounded-xl px-3.5 py-2.5 flex items-start gap-3">
            <RoleMark role={role} />
            <span className={QUIET}>{t(may)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
};

const List: React.FC = () => {
  const { data, error, reload } = useApi<{ members: TeamMember[] }>('/admin/team');
  const [id, setId] = useState('');
  const onDev = useStaff().site === 'dev';
  return (
    <Page title={t('الفريق')} onRefresh={reload}>
      {onDev ? (
        <p className="adm-card px-4 py-3 text-sm font-bold">{t('الفريق يتغير من الموقع الأصلي بس. موقع التجربة ياخذه منه.')}</p>
      ) : (
        <Card title={t('أضف شخص')} action={<Button kind="main" href={href('players')} onOpen={showMembers}>{t('اختر من اللاعبين')}</Button>}>
          <p className="text-base font-semibold leading-relaxed">{t('افتح اللاعب واضغط «أعطه صلاحية». أو اكتب رقم حسابه هنا.')}</p>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              go('team', id.trim());
            }}
          >
            <Field label={t('رقم الحساب')} dir="ltr" className="flex-1" autoComplete="off" spellCheck={false} maxLength={80} value={id} onChange={setId} />
            <Button type="submit" kind="main" disabled={!id.trim()} className="min-h-12">{t('ابحث')}</Button>
          </form>
          <p className={QUIET}>{t('إذا فيه أكثر من واحد بنفس الاسم، خله يفتح لوحة الإدارة ويرسل لك رقمه اللي يطلع له.')}</p>
        </Card>
      )}
      <HowItWorks />
      {error && <Failed error={error} onRetry={() => void reload()} />}
      {!data && !error && <Loading />}
      {data && (
        <Card title={t('أعضاء الفريق')}>
          {data.members.length === 0 ? (
            <Empty>{t('ما فيه أحد في الفريق غيرك')}</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.members.map((m) => (
                <li key={m.id}>
                  <Row href={onDev ? undefined : href('team', m.id)} testId="admin-member">
                    <Avatar name={playerName(m.name)} url={m.avatarUrl} />
                    <span className="flex-1 min-w-0 leading-snug">
                      <bdi className="block text-base font-bold truncate">{playerName(m.name)}</bdi>
                      <span className={QUIET}>{t('عضو من {0}', day(m.since))}</span>
                    </span>
                    <RoleMark role={m.role} />
                  </Row>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </Page>
  );
};

const Team: React.FC<{ id?: string }> = ({ id }) => {
  const onDev = useStaff().site === 'dev';
  return id && !onDev ? <Member key={id} id={id} /> : <List />;
};
export default Team;
