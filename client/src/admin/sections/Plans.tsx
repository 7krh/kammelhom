import React, { useState } from 'react';
import { MOST_PLANS, PLAY_MODES, type PlayMode, type SitePlan } from '@kammelhom/engine';
import { dayAndTime } from '../../online/text';
import { t } from '../../i18n';
import { Button, Card, Choice, ConfirmBox, Field, LABEL, QUIET, showDone } from '../ui';
import { putSite, type PartProps } from '../siteState';
import { MODE_NAMES } from './modes';
import '../english/sections';

const HOUR = 3_600_000;
/** What an input for a day and a time takes, in the time of this device. */
const inputOf = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

const When: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({ label, value, onChange }) => (
  <label className="flex flex-col gap-1.5 min-w-0">
    <span className={LABEL}>{label}</span>
    <input type="datetime-local" required value={value} onChange={(e) => onChange(e.target.value)} className="lobby-field [color-scheme:dark] h-12 w-full min-w-0 rounded-xl px-3 text-base font-semibold" />
  </label>
);

/** Messages and pauses that come and go by themselves. */
export const Plans: React.FC<PartProps> = ({ site, onSaved }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [ar, setAr] = useState('');
  const [en, setEn] = useState('');
  const [closed, setClosed] = useState<PlayMode[]>([]);
  const [removing, setRemoving] = useState<SitePlan | null>(null);
  const [asking, setAsking] = useState(false);
  const [start, end] = [Date.parse(from), Date.parse(until)];
  const words = { ar: ar.trim(), en: en.trim() };
  const hasMessage = Boolean(words.ar && words.en);
  const isHalf = Boolean(words.ar) !== Boolean(words.en);
  const isGood = start < end && end > Date.now() && !isHalf && (hasMessage || closed.length > 0);
  const modes = (p: Pick<SitePlan, 'closed'>) => p.closed.map((m) => t(MODE_NAMES[m])).join(' · ');
  return (
    <Card title={t('أشياء مجدولة')} testId="admin-plans">
      <p className={QUIET}>{t('رسالة أو توقيف يبدا ويخلص لحاله، مثل وقت التحديث.')}</p>
      {site.plans.length > 0 && (
        <ul className="flex flex-col gap-2">
          {[...site.plans].sort((a, b) => a.from - b.from).map((p) => (
            <li key={p.id} className="online-row rounded-xl ps-3.5 pe-2 py-2.5 flex items-center gap-3 leading-snug">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-[#f0c662]">{t('من {0} إلى {1}', dayAndTime(p.from), dayAndTime(p.until))}</span>
                {p.message && <span dir="auto" className="block text-base font-bold break-words">{p.message.ar}</span>}
                {p.closed.length > 0 && <span className="block text-sm font-semibold">{t('يوقف: {0}', modes(p))}</span>}
              </span>
              <Button onClick={() => setRemoving(p)}>{t('شيله')}</Button>
            </li>
          ))}
        </ul>
      )}
      {!isOpen ? (
        <Button
          className="self-start"
          data-testid="admin-plan-new"
          disabled={site.plans.length >= MOST_PLANS}
          onClick={() => {
            const next = Math.ceil(Date.now() / HOUR) * HOUR;
            setFrom(inputOf(next));
            setUntil(inputOf(next + HOUR));
            setIsOpen(true);
          }}
        >
          {t('جدول شيء جديد')}
        </Button>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setAsking(true);
          }}
        >
          <div className="grid sm:grid-cols-2 gap-2.5">
            <When label={t('يبدا')} value={from} onChange={setFrom} />
            <When label={t('يخلص')} value={until} onChange={setUntil} />
          </div>
          <Field label={t('الرسالة بالعربي (اختياري)')} dir="rtl" lines={2} maxLength={200} value={ar} onChange={setAr} />
          <Field label={t('الرسالة بالإنجليزي (اختياري)')} dir="ltr" lines={2} maxLength={200} value={en} onChange={setEn} />
          <div role="group" aria-label={t('وش يوقف؟')} className="flex flex-col gap-1.5">
            <span className={LABEL}>{t('وش يوقف؟')}</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {PLAY_MODES.map((m) => (
                <Choice key={m} selected={closed.includes(m)} onClick={() => setClosed((c) => (c.includes(m) ? c.filter((x) => x !== m) : [...c, m]))}>
                  {t(MODE_NAMES[m])}
                </Choice>
              ))}
            </div>
          </div>
          {isHalf && <p className="text-sm font-bold text-[#f0c662]">{t('اكتب الرسالة باللغتين.')}</p>}
          <div className="flex flex-wrap gap-2.5">
            <Button type="submit" kind="main" disabled={!isGood}>{t('جدوله')}</Button>
            <Button onClick={() => setIsOpen(false)}>{t('إلغاء')}</Button>
          </div>
        </form>
      )}
      {asking && (
        <ConfirmBox
          title={t('تجدوله؟')}
          verb={t('جدوله')}
          request={() => putSite((now) => ({ plans: [...now.plans, { id: crypto.randomUUID(), from: start, until: end, message: hasMessage ? words : null, closed }] }))}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            setIsOpen(false);
            setAr('');
            setEn('');
            setClosed([]);
            showDone(t('انجدول'));
            onSaved();
          }}
        >
          <p>{t('من {0} إلى {1}', dayAndTime(start), dayAndTime(end))}</p>
          {hasMessage && <p dir="rtl" className="rounded-xl bg-[var(--night-900)] px-3.5 py-2.5 break-words">{words.ar}</p>}
          {closed.length > 0 && <p>{t('يوقف: {0}', modes({ closed }))}</p>}
        </ConfirmBox>
      )}
      {removing && (
        <ConfirmBox
          title={t('تشيله من الجدول؟')}
          verb={t('شيله')}
          request={() => putSite((now) => ({ plans: now.plans.filter((p) => p.id !== removing.id) }))}
          onClose={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null);
            showDone(t('انشال من الجدول'));
            onSaved();
          }}
        >
          <p>{t('إذا كان شغال الحين يوقف على طول.')}</p>
        </ConfirmBox>
      )}
    </Card>
  );
};
