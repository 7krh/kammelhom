import React, { useState } from 'react';
import type { ClientMatchView, OnlineFailure, PlayerReportReason, Seat } from '@kammelhom/engine';
import { nameOf, t } from '../../i18n';
import { Choice, LobbyDialog } from '../lobby/LobbyParts';
import { EmotePicker } from '../social/EmotePicker';
import { LABEL, Problem, Spinner, useAction } from '../lobby/OnlineParts';

interface LeaveMatchDialogProps {
  ranked: boolean;
  defeat: boolean;
  alone: boolean;
  onLeave: () => void;
  onStay: () => void;
}

/** Asked before leaving a match that is not over. */
export const LeaveMatchDialog: React.FC<LeaveMatchDialogProps> = ({ ranked, defeat, alone, onLeave, onStay }) => (
  <LobbyDialog title={ranked ? t('تطلع من صكة تنافسية؟') : t('تطلع من الصكة؟')} testId="leave-match-dialog" maxWidth="max-w-sm" onClose={onStay}>
    <div className="flex flex-col gap-4 text-base font-semibold leading-relaxed">
      <p>
        {ranked
          ? t('بتنحسب عليك خسارة حتى لو فاز فريقك، وما تقدر ترجع للصكة.')
          : defeat
            ? t('بتنحسب عليك خسارة، والكمبيوتر يكمّل مكانك.')
            : alone
              ? t('صكتك ضد الكمبيوتر بتنتهي، وما تقدر ترجع لها.')
              : t('الكمبيوتر يكمّل مكانك، وتقدر ترجع بنفس الكود.')}
      </p>
      <button type="button" onClick={onStay} className="btn-go h-14 rounded-xl text-lg font-bold cursor-pointer">
        {t('أكمل اللعب')}
      </button>
      <button
        type="button"
        data-testid="leave-match-yes"
        onClick={onLeave}
        className="btn-night h-12 mb-1 rounded-xl font-bold cursor-pointer"
      >
        {defeat ? t('اطلع واحسبها خسارة') : t('اطلع')}
      </button>
    </div>
  </LobbyDialog>
);

/** In place of free chat while a ranked match runs: partners could tell each other their cards. */
export const EmotesOnly: React.FC<{ onSend: (id: string) => void }> = ({ onSend }) => (
  <div className="shrink-0 max-h-[70%] overflow-y-auto pt-3 short:pt-2 bg-[var(--night-800)]" data-testid="emotes-only">
    <p className="px-3 text-sm font-semibold">{t('الكتابة تفتح بعد نهاية الصكة')}</p>
    <EmotePicker onSend={onSend} />
  </div>
);

const REASONS: Array<[PlayerReportReason, string]> = [
  ['cheating', 'غش'],
  ['bot', 'برنامج يلعب عنه'],
  ['left', 'خرّب الصكة'],
  ['abuse', 'إساءة'],
];

/** Tells us about a player. We read it; nothing about it is public. */
export const ReportPlayerDialog: React.FC<{
  match: ClientMatchView;
  /** There the one who left can still be reported. */
  isContest: boolean;
  onReport: (seat: Seat, reason: PlayerReportReason) => Promise<{ ok: true } | OnlineFailure>;
  onNotify: (text: string) => void;
  onClose: () => void;
}> = ({ match, isContest, onReport, onNotify, onClose }) => {
  const [seat, setSeat] = useState<Seat | null>(null);
  const [reason, setReason] = useState<PlayerReportReason | null>(null);
  const { busy, error, run } = useAction();
  const others = [1, 2, 3].map((n) => ((match.viewerSeat + n) % 4) as Seat).filter((s) => !match.players[s].level && !(match.players[s].isBot && !isContest));

  return (
    <LobbyDialog title={t('بلاغ عن لاعب')} testId="report-player-dialog" maxWidth="max-w-sm" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div role="group" aria-label={t('اللاعب')}>
          <div className={`${LABEL} mb-1.5`}>{t('اللاعب')}</div>
          <div className="flex flex-col gap-2">
            {others.map((s) => (
              <Choice key={s} selected={seat === s} onClick={() => setSeat(s)}>
                <bdi className="truncate">{nameOf(match.players[s])}</bdi>
              </Choice>
            ))}
          </div>
        </div>
        <div role="group" aria-label={t('السبب')}>
          <div className={`${LABEL} mb-1.5`}>{t('السبب')}</div>
          <div className="grid grid-cols-2 gap-2">
            {REASONS.map(([key, label]) => (
              <Choice key={key} selected={reason === key} onClick={() => setReason(key)}>
                {t(label)}
              </Choice>
            ))}
          </div>
        </div>
        <Problem error={error} />
        <button
          type="button"
          data-testid="report-player-send"
          disabled={busy || seat === null || !reason}
          onClick={async () => {
            if (!(await run<object>(onReport(seat!, reason!)))) return;
            onNotify('وصلنا بلاغك، شكراً لك');
            onClose();
          }}
          className="btn-go h-14 mb-1 rounded-xl text-lg font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          {busy && <Spinner />}
          {t('إرسال')}
        </button>
      </div>
    </LobbyDialog>
  );
};
