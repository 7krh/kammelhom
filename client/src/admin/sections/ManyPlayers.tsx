import React, { useState } from 'react';
import { MANY_PLAYERS, type AdminPlayer, type ManyAction, type ManyDone } from '@kammelhom/engine';
import { api } from '../../online/api';
import { count, explain, playerName } from '../../online/text';
import { t } from '../../i18n';
import { Button, ConfirmBox, Field, QUIET, showDone } from '../ui';
import { ReadyReplies } from './ReadyReplies';
import { LENGTHS } from './Player';
import { untilOf } from './Report';
import '../english/sections';

const ACTIONS = [
  ['warn', 'إنذار'],
  ['tell', 'رسالة'],
  ['mute', 'منع كتابة'],
  ['rankedBan', 'منع من التنافسي'],
  ['ban', 'إيقاف'],
  ['follow', 'حطهم تحت المتابعة'],
  ['unfollow', 'شيلهم من المتابعة'],
] as const;
type Kind = (typeof ACTIONS)[number][0];
const isTimed = (kind: Kind): kind is 'ban' | 'mute' | 'rankedBan' => kind === 'ban' || kind === 'mute' || kind === 'rankedBan';
const isWritten = (kind: Kind): kind is 'warn' | 'tell' => kind === 'warn' || kind === 'tell';

/** The line under the list while players are being picked. */
export const ManyPlayers: React.FC<{ picked: AdminPlayer[]; onDone: () => void; onCancel: () => void }> = ({ picked, onDone, onCancel }) => {
  const [asking, setAsking] = useState(false);
  const [kind, setKind] = useState<Kind>('warn');
  const [length, setLength] = useState(0);
  const [text, setText] = useState('');
  const words = text.trim();
  const what = (): ManyAction => {
    if (isTimed(kind)) return { action: kind, until: untilOf(LENGTHS[length][1]), reason: words || undefined };
    return isWritten(kind) ? { action: kind, text: words } : { action: kind };
  };
  const look = 'lobby-field h-12 w-full rounded-xl px-3.5 text-base font-bold cursor-pointer';
  return (
    <>
      <div className="adm-many adm-card p-3 flex items-center gap-2" data-testid="admin-many">
        <span role="status" className="flex-1 text-sm font-bold">{t('اخترت {0} من {1}', picked.length, MANY_PLAYERS)}</span>
        <Button onClick={onCancel}>{t('إلغاء')}</Button>
        <Button kind="main" disabled={picked.length === 0} data-testid="admin-many-go" onClick={() => setAsking(true)}>{t('وش تسوي؟')}</Button>
      </div>
      {asking && (
        <ConfirmBox<ManyDone>
          title={count(picked.length, 'player')}
          verb={t('طبّق عليهم')}
          disabled={isWritten(kind) && !words}
          request={() => api('POST', '/admin/players/many', { ids: picked.map((p) => p.id), what: what() })}
          onClose={() => setAsking(false)}
          onDone={({ failed }) => {
            setAsking(false);
            const names = failed.map((f) => `${playerName(picked.find((p) => p.id === f.id)?.name ?? '')} (${explain({ ok: false, code: f.code })})`);
            showDone(failed.length === 0 ? t('تم على الكل') : t('تم على {0}، وما ضبط على: {1}', picked.length - failed.length, names.join(' · ')));
            onDone();
          }}
        >
          <p dir="auto" className={`${QUIET} max-h-24 py-1 overflow-y-auto`}>{picked.map((p) => playerName(p.name)).join(' · ')}</p>
          <select aria-label={t('وش تسوي؟')} data-testid="admin-many-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={look}>
            {ACTIONS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
          </select>
          {isTimed(kind) && (
            <select aria-label={t('المدة')} value={length} onChange={(e) => setLength(Number(e.target.value))} className={look}>
              {LENGTHS.map(([name], i) => <option key={name} value={i}>{t(name)}</option>)}
            </select>
          )}
          {(isTimed(kind) || isWritten(kind)) && (
            <>
              <ReadyReplies onPick={setText} />
              <Field label={isTimed(kind) ? t('السبب (اختياري)') : t('الرسالة')} lines={2} maxLength={isTimed(kind) ? 200 : 300} value={text} onChange={setText} />
            </>
          )}
        </ConfirmBox>
      )}
    </>
  );
};
