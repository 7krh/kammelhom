import React, { useState } from 'react';
import { api, useApi } from '../../online/api';
import { t } from '../../i18n';
import { Button, Card, ConfirmBox, Field, QUIET, showDone } from '../ui';
import '../english/sections';

const linesOf = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
/** Bold is all of Discord's formatting that the updates use. */
const withBold = (line: string) => line.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));

/** Writes in the updates room, looking like the notes about new versions. */
export const DiscordPost: React.FC = () => {
  const { data } = useApi<{ canPost: boolean }>('/admin/discord');
  const [arTitle, setArTitle] = useState('');
  const [arText, setArText] = useState('');
  const [enTitle, setEnTitle] = useState('');
  const [enText, setEnText] = useState('');
  const [asking, setAsking] = useState(false);
  const ar = { title: arTitle.trim(), points: linesOf(arText) };
  const en = { title: enTitle.trim(), points: linesOf(enText) };
  const isGood = [ar, en].every((p) => p.title && p.points.length > 0 && p.points.length <= 12 && p.points.every((l) => l.length <= 300));
  if (!data) return null;
  return (
    <Card title={t('منشور في ديسكورد')} testId="admin-discord">
      {!data.canPost ? (
        <p className={QUIET}>{t('هذا الموقع مو مربوط بديسكورد.')}</p>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setAsking(true);
          }}
        >
          <p className={QUIET}>{t('ينزل في غرفة التحديثات. كل سطر نقطة، و**كذا** يطلع عريض.')}</p>
          <Field label={t('العنوان بالعربي')} dir="rtl" maxLength={100} value={arTitle} onChange={setArTitle} />
          <Field label={t('الكلام بالعربي')} dir="rtl" lines={4} maxLength={1500} value={arText} onChange={setArText} />
          <Field label={t('العنوان بالإنجليزي')} dir="ltr" maxLength={100} value={enTitle} onChange={setEnTitle} />
          <Field label={t('الكلام بالإنجليزي')} dir="ltr" lines={4} maxLength={1500} value={enText} onChange={setEnText} />
          <Button type="submit" kind="main" className="self-start" disabled={!isGood}>{t('شوفه قبل ينزل')}</Button>
        </form>
      )}
      {asking && (
        <ConfirmBox
          title={t('تنزّله في ديسكورد؟')}
          verb={t('نزّله')}
          request={() => api('POST', '/admin/discord', { ar, en })}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            for (const clear of [setArTitle, setArText, setEnTitle, setEnText]) clear('');
            showDone(t('نزل المنشور'));
          }}
        >
          <div className="rounded-xl bg-[var(--night-900)] border-s-4 border-[#e3ac36] px-3.5 py-3 flex flex-col gap-2 max-h-72 overflow-y-auto break-words" data-testid="admin-discord-preview">
            <p dir="rtl" className="font-bold">{ar.title}</p>
            {ar.points.map((l, i) => <p key={i} dir="rtl">{withBold(l)}</p>)}
            <p dir="ltr" className="text-xs font-bold">{en.title}</p>
            {en.points.map((l, i) => <p key={i} dir="ltr" className="text-xs">• {withBold(l)}</p>)}
          </div>
          <p>{t('يشوفه كل اللي في السيرفر. تعديله أو حذفه بعدين من ديسكورد.')}</p>
        </ConfirmBox>
      )}
    </Card>
  );
};
