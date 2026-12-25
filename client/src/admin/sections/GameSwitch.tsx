import React, { useEffect, useState } from 'react';
import type { GameServerSwitched } from '@kammelhom/engine';
import { api, type Failure } from '../../online/api';
import { t } from '../../i18n';
import { useLive } from '../live';
import { Button, Card, Problem, QUIET } from '../ui';

/** Longer than this, something else is wrong, and the button comes back. */
const PATIENCE_MS = 4 * 60_000;

/** Turns the game server of the dev site off and on. Only the owner has it, on the dev site. */
export const GameSwitch: React.FC = () => {
  const { offline, recount } = useLive();
  const [busy, setBusy] = useState(false);
  const [turning, setTurning] = useState<'on' | 'off' | null>(null);
  const [wakePage, setWakePage] = useState<string | null>(null);
  const [error, setError] = useState<Failure | null>(null);

  useEffect(() => {
    if (!offline) setWakePage(null);
    if (turning === (offline ? 'off' : 'on')) setTurning(null);
  }, [offline, turning]);
  useEffect(() => {
    if (!turning) return;
    const asking = window.setInterval(recount, 5000);
    const giveUp = window.setTimeout(() => setTurning(null), PATIENCE_MS);
    return () => {
      window.clearInterval(asking);
      window.clearTimeout(giveUp);
    };
  }, [turning, recount]);

  const turn = async () => {
    setBusy(true);
    setError(null);
    const answer = await api<GameServerSwitched>('POST', '/admin/game-server', { on: offline });
    setBusy(false);
    if (!answer.ok) setError(answer);
    else if (answer.asleep) setWakePage(answer.wakePage);
    else setTurning(offline ? 'on' : 'off');
  };

  return (
    <Card
      testId="admin-game-switch"
      title={t('سيرفر اللعب')}
      action={<span className="adm-mark" data-warn={turning ? true : undefined}>{turning ? t('يتغيّر الحين') : offline ? t('مطفي') : t('شغّال')}</span>}
    >
      <p className={QUIET}>{t('طفّه وشغّله وقت ما تبي عشان تجرّب. القائمة والحسابات والإدارة تبقى شغّالة.')}</p>
      {turning && <p role="status" className="text-sm font-bold">{t('ياخذ دقيقة تقريباً.')}</p>}
      <Button kind={offline ? 'main' : 'plain'} busy={busy} disabled={turning !== null} onClick={() => void turn()} className="self-start">
        {offline ? t('شغّله') : t('طفّه')}
      </Button>
      {wakePage !== null && (
        <>
          <p role="status" className="text-sm font-bold">
            {t('الموقع نايم عشان ما يكلّف. افتح الصفحة، اضغط Run workflow، واختر wake. ياخذ كم دقيقة.')}
          </p>
          {wakePage && (
            <a href={wakePage} target="_blank" rel="noreferrer" className="btn-night min-h-11 px-4 rounded-xl text-sm font-bold flex items-center self-start">
              {t('افتح الصفحة في GitHub')}
            </a>
          )}
        </>
      )}
      <Problem error={error} />
    </Card>
  );
};
