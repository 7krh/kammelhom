import React, { useState } from 'react';
import type { ProblemReport } from '@kammelhom/engine';
import { api } from '../../online/api';
import { t, useLang } from '../../i18n';
import { Choice, LobbyDialog } from '../lobby/LobbyParts';
import { LABEL, Problem, Spinner, useAction } from '../lobby/OnlineParts';

const pick = (names: Array<[string, RegExp]>, from: string) => names.find(([, sign]) => sign.test(from))?.[0];

/** Kind of browser and screen, nothing that points to one device. */
function deviceText(): string {
  const ua = navigator.userAgent;
  const browser = pick([['Edge', /Edg/], ['Firefox', /Firefox|FxiOS/], ['Samsung', /SamsungBrowser/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]], ua);
  const system = pick([['Android', /Android/], ['iOS', /iPhone|iPad/], ['Windows', /Windows/], ['macOS', /Mac/], ['Linux', /Linux/]], ua);
  return [browser, system, `${window.innerWidth}×${window.innerHeight}`].filter(Boolean).join(', ');
}

interface ReportDialogProps {
  /** Where the player was. */
  screen: string;
  /** Set after a crash. */
  error?: string;
  onClose: () => void;
}

/** Sends a problem or an idea. It becomes a public issue, so the player sees everything that goes with it. */
const ReportDialog: React.FC<ReportDialogProps> = ({ screen, error: crash, onClose }) => {
  const language = useLang();
  const [kind, setKind] = useState<ProblemReport['kind']>(crash ? 'crash' : 'bug');
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const [device] = useState(deviceText);
  const { busy, error, run } = useAction();
  const details: ProblemReport['details'] = {
    // A full commit id looks like a token, and the server would take it out
    version: ((import.meta.env.VITE_APP_VERSION as string | undefined) ?? 'dev').slice(0, 7),
    screen,
    language,
    device,
    ...(crash && { error: crash }),
  };
  const labels: Record<keyof typeof details, string> = {
    version: t('الإصدار'),
    screen: t('الشاشة'),
    language: t('اللغة'),
    device: t('الجهاز'),
    error: t('الخطأ'),
  };

  return (
    <LobbyDialog
      title={crash ? t('إرسال بلاغ عن الخطأ') : t('بلاغ أو اقتراح')}
      testId="report-dialog"
      maxWidth="max-w-md"
      onClose={onClose}
    >
      {sent ? (
        <div role="status" className="flex flex-col gap-5 text-center">
          <p className="pt-3 text-lg font-bold">{t('وصلنا بلاغك، شكراً لك')}</p>
          <button type="button" onClick={onClose} className="btn-sand h-12 mb-1 rounded-xl font-bold cursor-pointer">
            {t('إغلاق')}
          </button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const report: ProblemReport = { kind, text: text.trim(), details };
            if (await run(api('POST', '/report', report))) setSent(true);
          }}
        >
          {!crash && (
            <div className="grid grid-cols-2 gap-2">
              <Choice selected={kind === 'bug'} onClick={() => setKind('bug')}>
                {t('مشكلة')}
              </Choice>
              <Choice selected={kind === 'idea'} onClick={() => setKind('idea')}>
                {t('اقتراح')}
              </Choice>
            </div>
          )}
          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>
              {crash ? t('وش كنت تسوي؟ (اختياري)') : kind === 'bug' ? t('وش صار؟ وكيف نقدر نشوف نفس المشكلة؟') : t('وش تقترح؟')}
            </span>
            <textarea
              data-testid="report-text"
              required={!crash}
              rows={4}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="lobby-field select-text rounded-xl p-3 text-base font-semibold leading-relaxed resize-none"
            />
          </label>
          <p className="text-sm font-bold text-[#f0c662] leading-relaxed">
            {t('البلاغ ينشر للعامة على GitHub، فلا تكتب اسمك أو رقمك أو أي معلومة شخصية.')}
          </p>
          <div>
            <h3 className={`${LABEL} mb-1.5`}>{t('ينرسل معه هذا فقط')}</h3>
            <dl data-testid="report-details" className="rounded-xl bg-black/20 px-3.5 py-2 text-sm font-semibold">
              {(Object.keys(details) as Array<keyof typeof details>).map((key) => (
                <div key={key} className="py-1 flex gap-3">
                  <dt className="w-16 shrink-0 text-[#d9c7a4]">{labels[key]}</dt>
                  <dd dir="ltr" className="flex-1 min-w-0 text-end rtl:text-start break-words whitespace-pre-wrap max-h-28 overflow-y-auto">
                    {details[key]}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <Problem error={error} />
          <button
            type="submit"
            data-testid="report-send"
            disabled={busy || (!crash && !text.trim())}
            className="btn-go h-14 mb-1 rounded-xl text-lg font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Spinner />}
            {t('إرسال')}
          </button>
        </form>
      )}
    </LobbyDialog>
  );
};
export default ReportDialog;
