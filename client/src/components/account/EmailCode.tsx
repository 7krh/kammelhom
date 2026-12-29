import React, { useState } from 'react';
import { latinDigits, t } from '../../i18n';
import { clock, useNow } from '../../online/text';

const RESEND_MS = 60_000;
const TEXT_BUTTON = 'lobby-quiet h-11 px-2 -mx-2 rounded-xl text-sm font-bold underline underline-offset-4 cursor-pointer';

interface EmailCodeProps {
  email: string;
  busy: boolean;
  sentAt: number;
  /** What went wrong, shown under the code. */
  problem: React.ReactNode;
  /** Six digits were typed. False clears them. */
  onCode: (code: string) => Promise<boolean>;
  onType: () => void;
  onResend: () => void;
  onBack: () => void;
}

/** The second step wherever we send a code to an address. */
export const EmailCode: React.FC<EmailCodeProps> = ({ email, busy, sentAt, problem, onCode, onType, onResend, onBack }) => {
  const [code, setCode] = useState('');
  /** The digits of a wrong code, on their way out. */
  const [gone, setGone] = useState('');
  const [isRight, setRight] = useState(false);
  const wait = sentAt + RESEND_MS - useNow();

  const type = async (text: string) => {
    const digits = latinDigits(text).replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    setGone('');
    onType();
    if (digits.length < 6 || busy) return;
    if (await onCode(digits)) return setRight(true);
    setCode('');
    setGone(digits);
  };

  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="signin-code" className="text-base font-semibold leading-relaxed">
        {t('أرسلنا رمز من 6 أرقام إلى')} <bdi className="font-bold [overflow-wrap:anywhere]">{email}</bdi>
      </label>
      {/* One field, seen as a place for every digit */}
      <div dir="ltr" className="code-row" data-busy={busy || undefined} data-right={isRight || undefined}>
        <input
          id="signin-code"
          data-testid="signin-code"
          dir="ltr"
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => void type(e.target.value)}
          // A tap on an earlier place still writes in the next free one
          onSelect={(e) => {
            const { selectionStart: from, selectionEnd: to } = e.currentTarget;
            if (from === to && from !== code.length) e.currentTarget.setSelectionRange(code.length, code.length);
          }}
          readOnly={busy || isRight} // switched off it would lose the phone's keyboard
          className="code-input select-text"
        />
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} aria-hidden="true" data-full={i < code.length || undefined} data-next={i === code.length || undefined}>
            {i < code.length && <b key={code[i]}>{code[i]}</b>}
            {gone && <b className="code-gone">{gone[i]}</b>}
          </span>
        ))}
      </div>
      <p className="text-sm font-semibold text-[#d9c7a4]">{t('ما وصلك؟ شف مجلد الرسائل غير المرغوبة.')}</p>
      {problem}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <button type="button" onClick={onBack} className={TEXT_BUTTON}>
          {t('رجوع')}
        </button>
        <button
          type="button"
          data-testid="signin-resend"
          disabled={wait > 0 || busy}
          onClick={() => {
            setCode('');
            onResend();
          }}
          className={`${TEXT_BUTTON} disabled:no-underline disabled:cursor-default disabled:text-[#d9c7a4]`}
        >
          {wait > 0 ? t('تقدر تعيد الإرسال بعد {0}', clock(wait + 999)) : t('أعد إرسال الرمز')}
        </button>
      </div>
    </div>
  );
};
