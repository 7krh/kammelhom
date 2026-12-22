import React, { useEffect, useRef, useState } from 'react';
import type { QueueOffer, QueueStatus, RankedResult } from '@kammelhom/engine';
import { soundEngine } from '../../audio/sounds';
import { clock, count, useNow } from '../../online/text';
import { t } from '../../i18n';
import { LobbyDialog } from '../lobby/LobbyParts';
import { Spinner } from '../lobby/OnlineParts';
import { RankedOutcome } from './RankedOutcome';

/** Under the menu's header while searching. */
export const QueueBar: React.FC<{ status: QueueStatus; connected: boolean; onLeave: () => void }> = ({
  status,
  connected,
  onLeave,
}) => {
  const now = useNow();
  return (
    <div data-testid="queue-bar" className="shrink-0 bg-[var(--night-900)] border-b-2 border-[#c9973a] text-[#f8ebcf]">
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 py-2 flex items-center gap-3">
        <span className="text-[#e3ac36]">
          <Spinner />
        </span>
        <div className="flex-1 min-w-0 leading-tight sm:flex sm:items-center sm:gap-4" role="status">
          <div className="text-sm sm:text-base font-bold">{connected ? t('نبحث لك عن صكة') : t('جاري الاتصال...')}</div>
          <div className="text-xs sm:text-sm font-semibold text-[#d9c7a4]">
            {t('{0} في البحث', count(status.searching, 'player'))}
          </div>
        </div>
        <span dir="ltr" className="text-xl font-bold tabular-nums text-[#f0c662]">
          {clock(now - status.waitingSince)}
        </span>
        <button
          type="button"
          data-testid="queue-leave"
          onClick={onLeave}
          className="btn-sand h-11 px-4 mb-0.5 rounded-xl text-sm font-bold cursor-pointer"
        >
          {t('إلغاء')}
        </button>
      </div>
    </div>
  );
};

/** The rug with its four places: one lights up for everyone who accepted. */
export const Places: React.FC<{ accepted: number; className: string }> = ({ accepted, className }) => (
  <svg viewBox="0 0 120 120" className={`shrink-0 ${className}`} aria-hidden="true" fill="none" strokeWidth="2">
    {[
      [60, 108],
      [108, 60],
      [60, 12],
      [12, 60],
    ].map(([cx, cy], i) => (
      <circle
        key={i}
        cx={cx}
        cy={cy}
        r="10"
        fill={i < accepted ? '#e3ac36' : 'none'}
        stroke={i < accepted ? '#f8ebcf' : '#a08a66'}
        strokeDasharray={i < accepted ? undefined : '4 4'}
      />
    ))}
    <rect x="30" y="30" width="60" height="60" rx="3" fill="#17110d" stroke="#c9973a" />
    <path d="M60 37 83 60 60 83 37 60z" stroke="#c9973a" />
    <path d="M60 47 73 60 60 73 47 60z" fill="#e3ac36" />
    <path d="M60 54 66 60 60 66 54 60z" fill="#f8ebcf" />
  </svg>
);

/** A match was found: everyone has to say yes. */
export const OfferDialog: React.FC<{ offer: QueueOffer; onAnswer: (accept: boolean) => void }> = ({ offer, onAnswer }) => {
  const [accepted, setAccepted] = useState(false);
  const left = Math.max(0, Math.ceil((offer.expiresAt - useNow()) / 1000));
  const length = useRef(left);
  const acceptRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    soundEngine.playChatPing();
    acceptRef.current?.focus();
  }, []);

  return (
    <LobbyDialog title={t('لقينا لك صكة!')} testId="queue-offer" maxWidth="max-w-sm">
      <div className="flex flex-col gap-4 short:gap-2.5 text-center">
        <Places accepted={offer.accepted} className="h-36 short:h-20 mx-auto" />
        <div role="status" className="text-base font-bold">
          {t('قبل {0} من 4', offer.accepted)}
        </div>
        <div className="h-2.5 shrink-0 rounded-full bg-[var(--night-900)] overflow-hidden" aria-hidden="true">
          <div
            className="h-full rounded-full bg-[#e3ac36] transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
            style={{ width: `${length.current ? (left / length.current) * 100 : 0}%` }}
          />
        </div>
        {accepted ? (
          <p className="min-h-16 mb-1 flex items-center justify-center gap-2 text-base font-semibold text-[#d9c7a4]">
            <Spinner />
            {t('بانتظار البقية')}
          </p>
        ) : (
          <>
            <div className="flex flex-col short:flex-row-reverse gap-3">
              <button
                ref={acceptRef}
                type="button"
                data-testid="queue-accept"
                onClick={() => {
                  setAccepted(true);
                  onAnswer(true);
                }}
                className="btn-go h-16 short:h-12 short:flex-1 shrink-0 rounded-2xl text-2xl font-bold cursor-pointer"
              >
                {t('قبول')} <span className="tabular-nums">({left})</span>
              </button>
              <button
                type="button"
                data-testid="queue-decline"
                onClick={() => onAnswer(false)}
                className="btn-night h-12 px-6 shrink-0 rounded-xl text-base font-bold cursor-pointer"
              >
                {t('رفض')}
              </button>
            </div>
            <p className="text-sm font-semibold text-[#d9c7a4]">{t('إذا رفضت أو ما رديت، توقف عن البحث فترة قصيرة.')}</p>
          </>
        )}
      </div>
    </LobbyDialog>
  );
};

/** For a result that arrives when the table is already gone. */
export const ResultDialog: React.FC<{ result: RankedResult; onClose: () => void }> = ({ result, onClose }) => (
  <LobbyDialog title={t('نتيجة الصكة التنافسية')} testId="ranked-result-dialog" maxWidth="max-w-sm" onClose={onClose}>
    <div className="py-3">
      <RankedOutcome result={result} />
    </div>
  </LobbyDialog>
);
