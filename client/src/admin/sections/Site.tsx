import React, { useState } from 'react';
import { X } from 'lucide-react';
import { PLAY_MODES, type PlayMode, type SiteState } from '@kammelhom/engine';
import { api, useApi, type Answer } from '../../online/api';
import { dayAndTime, explain } from '../../online/text';
import { t } from '../../i18n';
import { Button, Card, Choices, ConfirmBox, Failed, Field, Loading, Page, Problem, QUIET, showDone, showUndo, useAction } from '../ui';

type Saved = { site: SiteState };
/** Changes one part, and keeps what somebody else changed in the others meanwhile. */
type Change = (site: SiteState) => Partial<SiteState>;
async function put(change: Change): Promise<Answer<Saved>> {
  const now = await api<Saved>('GET', '/admin/site');
  return now.ok ? api<Saved>('PUT', '/admin/site', { ...now.site, ...change(now.site) }) : now;
}

const HOUR = 3_600_000;
type PartProps = { site: SiteState; onSaved: () => void };

const Message: React.FC<PartProps> = ({ site, onSaved }) => {
  const [ar, setAr] = useState(site.message?.ar ?? '');
  const [en, setEn] = useState(site.message?.en ?? '');
  const [hours, setHours] = useState(0);
  const [asking, setAsking] = useState<'show' | 'remove' | null>(null);
  const isOver = (site.message?.until ?? Infinity) <= Date.now();
  const message = { ar: ar.trim(), en: en.trim() };
  const same = !isOver && hours === 0 && !site.message?.until && message.ar === site.message?.ar && message.en === site.message?.en;
  return (
    <Card title={t('رسالة للكل')}>
      <p className={QUIET}>{!site.message
          ? t('ما فيه رسالة الحين.')
          : isOver
            ? t('الرسالة خلص وقتها.')
            : site.message.until
              ? t('الرسالة ظاهرة لكل اللي في اللعبة إلى {0}.', dayAndTime(site.message.until))
              : t('الرسالة ظاهرة الحين لكل اللي في اللعبة.')}</p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setAsking('show');
        }}
      >
        <Field label={t('بالعربي')} dir="rtl" lines={2} maxLength={200} required value={ar} onChange={setAr} />
        <Field label={t('بالإنجليزي')} dir="ltr" lines={2} maxLength={200} required value={en} onChange={setEn} />
        <Choices
          label={t('لين متى؟')}
          options={[[0, t('لين أشيلها')], [1, t('ساعة')], [6, t('6 ساعات')], [24, t('يوم')]]}
          value={hours}
          onChange={setHours}
        />
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" kind="main" disabled={!message.ar || !message.en || same}>{t('اعرضها للكل')}</Button>
          {site.message && <Button onClick={() => setAsking('remove')}>{t('شيل الرسالة')}</Button>}
        </div>
      </form>
      {asking && (
        <ConfirmBox
          title={asking === 'show' ? t('تعرض الرسالة؟') : t('تشيل الرسالة؟')}
          verb={asking === 'show' ? t('اعرضها للكل') : t('شيل الرسالة')}
          request={() => put(() => ({ message: asking === 'show' ? { ...message, ...(hours > 0 && { until: Date.now() + hours * HOUR }) } : null }))}
          onDone={() => {
            if (asking === 'remove') {
              setAr('');
              setEn('');
            }
            showDone(asking === 'show' ? t('الرسالة ظاهرة للكل') : t('انشالت الرسالة'));
            setAsking(null);
            onSaved();
          }}
          onClose={() => setAsking(null)}
        >
          {asking === 'show' ? (
            <>
              <p>{hours > 0 ? t('تطلع الحين لكل اللي في اللعبة، وتختفي لحالها بعد الوقت اللي اخترته.') : t('تطلع الحين لكل اللي في اللعبة، وتبقى لين تشيلها.')}</p>
              <p dir="rtl" className="rounded-xl bg-[var(--night-900)] px-3.5 py-2.5 break-words">{message.ar}</p>
              <p dir="ltr" className="rounded-xl bg-[var(--night-900)] px-3.5 py-2.5 break-words">{message.en}</p>
            </>
          ) : (
            <p>{t('تختفي من عند الكل.')}</p>
          )}
        </ConfirmBox>
      )}
    </Card>
  );
};

export const MODE_NAMES: Record<PlayMode, string> = { quick: 'لعب سريع', ranked: 'تنافسي', friends: 'جلسات مفتوحة ودوريات' };

const Pause: React.FC<PartProps> = ({ site, onSaved }) => {
  const [asking, setAsking] = useState<PlayMode | null>(null);
  const isClosed = (mode: PlayMode) => site.closed.includes(mode);
  const name = asking && t(MODE_NAMES[asking]);
  return (
    <Card title={t('اللعب مع الناس')}>
      <p className={QUIET}>{t('إذا وقّفت شيء ما تبدأ فيه صكات جديدة. الصكات الشغالة تكمّل، واللعب ضد الكمبيوتر يبقى.')}</p>
      <ul className="flex flex-col gap-2">
        {PLAY_MODES.map((mode) => (
          <li key={mode} className="online-row rounded-xl ps-3.5 pe-2 py-2 flex items-center gap-3">
            <span className="flex-1 min-w-0 text-base font-bold">{t(MODE_NAMES[mode])}</span>
            <span className="adm-mark" data-warn={isClosed(mode) || undefined}>{isClosed(mode) ? t('واقف') : t('شغّال')}</span>
            <Button kind={isClosed(mode) ? 'main' : 'plain'} data-testid={`admin-pause-${mode}`} onClick={() => setAsking(mode)}>
              {isClosed(mode) ? t('رجّعه') : t('وقّفه')}
            </Button>
          </li>
        ))}
      </ul>
      {asking && (
        <ConfirmBox
          title={isClosed(asking) ? t('ترجّع: {0}؟', name!) : t('توقّف: {0}؟', name!)}
          verb={isClosed(asking) ? t('رجّعه') : t('وقّفه')}
          request={() => put(({ closed }) => ({ closed: isClosed(asking) ? closed.filter((m) => m !== asking) : [...new Set([...closed, asking])] }))}
          onDone={() => {
            setAsking(null);
            showDone(isClosed(asking) ? t('رجع: {0}', name!) : t('وقف: {0}', name!));
            onSaved();
          }}
          onClose={() => setAsking(null)}
        >
          <p>{isClosed(asking) ? t('يقدر الكل يبدأ صكات جديدة.') : t('ما يقدر أحد يبدأ صكة جديدة فيه لين ترجّعه.')}</p>
        </ConfirmBox>
      )}
    </Card>
  );
};

const adding = (words: string[]): Change => (now) => ({ words: [...new Set([...now.words, ...words])] });

const Words: React.FC<PartProps> = ({ site, onSaved }) => {
  const [typed, setTyped] = useState('');
  const { busy, error, run } = useAction();
  const save = async (change: Change) => {
    const answer = await run(put(change));
    if (answer) onSaved();
    return answer;
  };
  const remove = async (word: string) => {
    if (await save((now) => ({ words: now.words.filter((w) => w !== word) }))) {
      showUndo(t('انشالت «{0}»', word), async () => {
        const answer = await put(adding([word]));
        if (answer.ok) onSaved();
        else showDone(explain(answer));
      });
    }
  };
  const words = typed.split(/[\n,،]/).map((w) => w.trim()).filter(Boolean);
  return (
    <Card title={t('كلمات ممنوعة زيادة')}>
      <p className={QUIET}>{t('ممنوعة في الأسماء والدردشة، غير الكلمات اللي في اللعبة أصلاً.')}</p>
      <form
        className="flex items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save(adding(words))) setTyped('');
        }}
      >
        <Field label={t('كلمة جديدة')} className="flex-1" autoComplete="off" value={typed} onChange={setTyped} />
        <Button type="submit" kind="main" busy={busy} disabled={words.length === 0} className="min-h-12">{t('أضف')}</Button>
      </form>
      <Problem error={error} />
      {site.words.length === 0 ? (
        <p className={QUIET}>{t('ما أضفت كلمات للحين.')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {site.words.map((word) => (
            <li key={word} className="online-row rounded-xl ps-3.5 flex items-center text-sm font-bold max-w-full">
              <bdi className="truncate">{word}</bdi>
              <button
                type="button"
                disabled={busy}
                aria-label={t('إزالة {0}', word)}
                onClick={() => void remove(word)}
                className="lobby-quiet w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

const Site: React.FC = () => {
  const { data, error, reload } = useApi<Saved>('/admin/site');
  const part = data && { site: data.site, onSaved: () => void reload() };
  return (
    <Page title={t('الموقع')} onRefresh={reload}>
      {error && <Failed error={error} onRetry={() => void reload()} />}
      {!part && !error && <Loading />}
      {part && (
        <div className="grid lg:grid-cols-2 gap-3 lg:gap-4 items-start">
          <Message {...part} />
          <Pause {...part} />
          <Words {...part} />
        </div>
      )}
    </Page>
  );
};
export default Site;
