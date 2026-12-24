import React, { useState } from 'react';
import type { ToolUse } from '@kammelhom/engine';
import { api, type Failure } from '../../online/api';
import { latinDigits, t } from '../../i18n';
import { Button, Card, Field, Page, Problem, QUIET, showDone, useAction } from '../ui';
import '../english/tools';

/** What the codes mean here, where they are about a table. */
const TABLE_PROBLEMS: Partial<Record<Failure['code'], string>> = {
  NOT_FOUND: 'ما لقينا صكة شغالة لك. ابدأ وحدة وارجع هنا.',
  NOT_ALLOWED: 'الأدوات ما تشتغل في التنافسي والدوري واللعب السريع.',
  INVALID: 'النقاط لازم تكون أقل من نهاية الصكة.',
};

const Tools: React.FC = () => {
  const { busy, error, run } = useAction();
  const [ours, setOurs] = useState('');
  const [theirs, setTheirs] = useState('');
  const use = async (tool: ToolUse) => {
    if (await run(api('POST', '/admin/tools', tool))) showDone(t('تم، شوف الجلسة'));
  };
  const problem = error && TABLE_PROBLEMS[error.code];
  const digits = (set: (v: string) => void) => (v: string) => set(latinDigits(v).replace(/\D/g, ''));
  const points = { inputMode: 'numeric', maxLength: 4, dir: 'ltr', required: true, className: 'flex-1' } as const;

  return (
    <Page title={t('أدوات التجربة')}>
      <p className="adm-card px-4 py-3 text-sm font-semibold leading-relaxed">
        {t('تشتغل على الجلسة اللي أنت جالس فيها الحين: مع أصحابك أو ضد الكمبيوتر. افتح اللعبة في صفحة ثانية بنفس الحساب.')}
      </p>
      {problem ? <p role="alert" className="adm-card px-4 py-3 text-sm font-bold text-[#f0c662]">{t(problem)}</p> : error && (
        <div className="adm-card px-4 py-3"><Problem error={error} /></div>
      )}
      <div className="grid lg:grid-cols-3 gap-3 lg:gap-4 items-start">
        <Card title={t('الكمبيوتر يلعب عنك')}>
          <p className={QUIET}>{t('من الحين إلى نهاية الجولة، وبعدها يرجع اللعب لك.')}</p>
          <Button kind="main" disabled={busy} onClick={() => void use({ tool: 'autoRound' })}>{t('خله يلعب')}</Button>
        </Card>
        <Card title={t('غيّر النقاط')}>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void use({ tool: 'score', ours: Number(ours), theirs: Number(theirs) });
            }}
          >
            <div className="flex gap-2.5">
              <Field {...points} label={t('لنا')} value={ours} onChange={digits(setOurs)} />
              <Field {...points} label={t('لهم')} value={theirs} onChange={digits(setTheirs)} />
            </div>
            <Button type="submit" kind="main" disabled={busy || !ours || !theirs}>{t('غيّرها')}</Button>
          </form>
        </Card>
        <Card title={t('أنهِ الصكة')}>
          <p className={QUIET}>{t('تنتهي الحين وتطلع شاشة النتيجة. تنحسب في فوزك وخسارتك.')}</p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button disabled={busy} onClick={() => void use({ tool: 'finish', won: true })}>{t('نفوز')}</Button>
            <Button disabled={busy} onClick={() => void use({ tool: 'finish', won: false })}>{t('نخسر')}</Button>
          </div>
        </Card>
      </div>
    </Page>
  );
};
export default Tools;
