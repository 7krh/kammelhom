import React from 'react';
import { dir, t } from '../i18n';
import { useBusy } from '../online/doors';

/** While a request waits for room on the servers. */
export const BusyLine: React.FC = () => {
  const busy = useBusy();
  return (
    <div
      dir={dir()}
      role="status"
      className={`fixed left-1/2 -translate-x-1/2 bottom-20 z-[60] w-max max-w-[calc(100vw-1.5rem)] bg-[#f8ebcf] border-2 border-[var(--line)] text-[var(--night-700)] px-5 py-2 rounded-2xl text-sm font-bold text-center shadow-[0_3px_0_var(--line),0_12px_24px_rgba(0,0,0,0.35)] pointer-events-none transition-opacity duration-200 ${busy ? '' : 'invisible opacity-0'}`}
    >
      {busy && t('زحمة شوي، لحظات…')}
    </div>
  );
};
