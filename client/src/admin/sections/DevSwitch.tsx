import React, { useState } from 'react';
import type { DevSite } from '@kammelhom/engine';
import { api, useApi } from '../../online/api';
import { t } from '../../i18n';
import { Button, Card, ConfirmBox, Loading, Problem, QUIET, showDone, useEvery } from '../ui';

/** Turns the dev site on and off. Only the owner has it, on the real site. */
export const DevSwitch: React.FC = () => {
  const { data, error, reload } = useApi<DevSite>('/admin/dev-site');
  const [asking, setAsking] = useState(false);
  useEvery(20_000, reload);
  if (!data) return error ? <Card title={t('موقع التجربة')}><Problem error={error} /></Card> : <Loading rows={1} />;
  const { awake, changing, canSwitch, page } = data;
  const verb = awake ? t('طفّه') : t('شغّله');
  return (
    <Card
      testId="admin-dev-site"
      title={t('موقع التجربة')}
      action={<span className="adm-mark" data-warn={changing || undefined}>{changing ? t('يتغيّر الحين') : awake ? t('شغّال') : t('مطفي')}</span>}
    >
      <p className={QUIET}>{t('يكلّف تقريباً 5 سنت في الساعة وهو شغّال. يطفي لحاله إذا ما استخدمه أحد ساعتين، ويشتغل لحاله مع كل تحديث.')}</p>
      {changing && <p className="text-sm font-bold">{t('ياخذ كم دقيقة.')}</p>}
      {canSwitch ? (
        <Button kind={awake ? 'plain' : 'main'} disabled={changing} onClick={() => setAsking(true)} className="self-start">{verb}</Button>
      ) : (
        <>
          <p className={QUIET}>{t('الزر يحتاج مفتاح من GitHub. لين تحطه، افتح الصفحة واضغط Run workflow، واختر wake أو sleep.')}</p>
          <a href={page} target="_blank" rel="noreferrer" className="btn-night min-h-11 px-4 rounded-xl text-sm font-bold flex items-center self-start">
            {t('افتح الصفحة في GitHub')}
          </a>
        </>
      )}
      {asking && (
        <ConfirmBox
          title={awake ? t('تطفي موقع التجربة؟') : t('تشغّل موقع التجربة؟')}
          verb={verb}
          request={() => api('POST', '/admin/dev-site', { awake: !awake })}
          onDone={() => {
            setAsking(false);
            showDone(t('بدأ، ياخذ كم دقيقة'));
            void reload();
          }}
          onClose={() => setAsking(false)}
        >
          <p>{awake ? t('توقف أي صكة فيه. الحسابات تبقى، والموقع الأصلي ما يتأثر.') : t('يرجع بنفس الحسابات والنسخة اللي كانت فيه.')}</p>
        </ConfirmBox>
      )}
    </Card>
  );
};
