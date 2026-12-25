import React, { useState } from 'react';
import type { MatchSettings } from '@kammelhom/engine';
import { Lock, Users } from 'lucide-react';
import type { JoinAnswer } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { Choice, DialogError, LobbyDialog, Options, RuleOptions, type TableRules } from './LobbyParts';
import { Resting } from './Resting';

interface OpenTableDialogProps {
  /** Opened to play with friends: private is chosen first. */
  forFriends: boolean;
  defaults: TableRules;
  connected: boolean;
  /** Inside Discord there are no links to a table. */
  inDiscord: boolean;
  onOpen: (table: { isPrivate: boolean; settings: Partial<MatchSettings> }) => Promise<JoinAnswer>;
  onClose: () => void;
}

export const OpenTableDialog: React.FC<OpenTableDialogProps> = ({
  forFriends,
  defaults,
  connected,
  inDiscord,
  onOpen,
  onClose,
}) => {
  const [isPrivate, setIsPrivate] = useState(forFriends);
  const [rules, setRules] = useState(defaults);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <LobbyDialog title={t('افتح جلسة')} testId="create-session-dialog" maxWidth="max-w-md short:max-w-xl" onClose={onClose}>
      <form
        data-testid="create-session-form"
        className="flex flex-col gap-4 short:gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const res = await onOpen({ isPrivate, settings: { ...rules, targetScore: 152 } });
          setBusy(false);
          if (!res.ok) setError(res.error ?? 'حدث خطأ غير متوقع');
        }}
      >
        <Options label={t('مين يقدر يدخل؟')} className="grid-cols-2">
          {(
            [
              [false, 'public', Users, t('عامة'), t('تطلع للكل في القائمة')],
              [true, 'private', Lock, t('خاصة'), inDiscord ? t('بالكود بس') : t('بالكود أو الرابط بس')],
            ] as const
          ).map(([value, id, Icon, label, note]) => (
            <Choice
              key={id}
              data-testid={`create-privacy-${id}`}
              selected={isPrivate === value}
              onClick={() => setIsPrivate(value)}
              className="flex-col gap-0.5! py-2.5 short:py-1.5"
            >
              <span className="flex items-center gap-1.5 text-base">
                <Icon className="w-5 h-5" />
                {label}
              </span>
              <span className="text-xs font-semibold">{note}</span>
            </Choice>
          ))}
        </Options>
        <RuleOptions rules={rules} onChange={(change) => setRules({ ...rules, ...change })} />
        {error && <DialogError text={error} />}
        <Resting />
        <button
          type="submit"
          data-testid="create-session-submit"
          disabled={!connected || busy}
          className="btn-go h-14 short:h-12 mb-1 rounded-xl font-bold text-lg shrink-0 cursor-pointer"
        >
          {t('افتح الجلسة')}
        </button>
      </form>
    </LobbyDialog>
  );
};
