import React, { useState } from 'react';
import { api } from '../../online/api';
import { t } from '../../i18n';
import { Button, Card, ConfirmBox, QUIET, showDone } from '../ui';

/** Only the owner has it, with a sign-in from the last minutes. */
export const Restart: React.FC = () => {
  const [asking, setAsking] = useState(false);
  return (
    <Card testId="admin-restart" title={t('سيرفر اللعب')}>
      <p className={QUIET}>{t('إذا علّق السيرفر أو توقف، شغّله من جديد من هنا.')}</p>
      <Button onClick={() => setAsking(true)} className="self-start">{t('أعد تشغيل السيرفر')}</Button>
      {asking && (
        <ConfirmBox
          title={t('تعيد تشغيل سيرفر اللعب؟')}
          verb={t('أعد التشغيل')}
          request={() => api('POST', '/admin/restart')}
          onDone={() => {
            setAsking(false);
            showDone(t('بدأ، ياخذ كم دقيقة'));
          }}
          onClose={() => setAsking(false)}
        >
          <p>{t('اللي يلعبون الحين ممكن ينقطعون شوي. الحسابات والرتب ما تتأثر.')}</p>
        </ConfirmBox>
      )}
    </Card>
  );
};
