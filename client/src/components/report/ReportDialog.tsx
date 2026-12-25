import React, { useState } from 'react';
import type { ProblemReport } from '@kammelhom/engine';
import { api } from '../../online/api';
import { t, useLang } from '../../i18n';
import { LobbyDialog } from '../lobby/LobbyParts';
import { LABEL, Problem, Spinner, useAction } from '../lobby/OnlineParts';
import { detailsOf } from './details';

/** Sends a crash of the page. It becomes a public issue. Everything else goes to support. */
const ReportDialog: React.FC<{ error: string; onClose: () => void }> = ({ error: crash, onClose }) => {
  const language = useLang();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();

  return (
    <LobbyDialog title={t('إرسال بلاغ عن الخطأ')} testId="report-dialog" maxWidth="max-w-md" onClose={onClose}>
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
            const report: ProblemReport = { kind: 'crash', text: text.trim(), details: detailsOf('crash', language, crash) };
            if (await run(api('POST', '/report', report))) setSent(true);
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>{t('وش كنت تسوي؟ (اختياري)')}</span>
            <textarea
              data-testid="report-text"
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
          <Problem error={error} />
          <button
            type="submit"
            data-testid="report-send"
            disabled={busy}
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
