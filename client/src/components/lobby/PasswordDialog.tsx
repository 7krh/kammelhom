import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import type { JoinAnswer } from '../../net/useGameSocket';
import { t } from '../../i18n';
import { DialogError, LobbyDialog } from './LobbyParts';

/** For a table that still has a password. */
export const PasswordDialog: React.FC<{
  roomId: string;
  onEnter: (password: string) => Promise<JoinAnswer>;
  onClose: () => void;
}> = ({ roomId, onEnter, onClose }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <LobbyDialog
      title={
        <>
          <Lock className="w-5 h-5 text-[#f0c662]" />
          {t('طاولة خاصة')} <bdi>{roomId}</bdi>
        </>
      }
      testId="room-password-modal"
      maxWidth="max-w-xs"
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await onEnter(password.trim());
          if (!res.ok) setError(res.error ?? 'كلمة المرور غير صحيحة');
        }}
      >
        <input
          type="password"
          autoComplete="off"
          data-testid="join-password-input"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(null);
          }}
          placeholder={t('أدخل كلمة المرور')}
          aria-label={t('أدخل كلمة المرور')}
          className="lobby-field h-12 rounded-xl px-3.5 text-base font-bold"
        />
        {error && <DialogError text={error} />}
        <button
          type="submit"
          data-testid="join-password-submit"
          disabled={!password.trim()}
          className="btn-go h-12 mb-1 rounded-xl text-base font-bold cursor-pointer"
        >
          {t('دخول')}
        </button>
      </form>
    </LobbyDialog>
  );
};
