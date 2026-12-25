import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { AdminGames, AdminOverview, StaffOverview } from '@kammelhom/engine';
import { useApi } from '../online/api';
import { span } from '../online/text';
import { t } from '../i18n';
import { useLiveResting, watchLive } from '../net/resting';
import { liveOf, type FromLine, type Live, type Signs } from './liveState';
import { openStaffLine } from './staffLine';
import { QUIET, useEvery, useStaff } from './ui';

/** How often to ask the API while no game server tells the news by itself. */
export const ASK_MS = 15_000;

const LiveContext = createContext<Live & { overview?: AdminOverview; recount: () => void }>({ live: false, offline: false, recount: () => {} });
export const useLive = () => useContext(LiveContext);

/** One connection for the whole page, and the numbers from the API beside it. */
export const LiveProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { can } = useStaff();
  const mayListen = can('games');
  const [line, setLine] = useState<FromLine>({ live: false });
  const isLost = useLiveResting();
  const { data: overview, reload } = useApi<AdminOverview & Signs>('/admin/overview?days=1');
  useEvery(mayListen && !line.live ? ASK_MS : 60_000, reload);

  useEffect(() => {
    if (!mayListen) return;
    const watch = watchLive();
    watch.lost(); // until the first connection
    const close = openStaffLine({
      on: {
        'staff:overview': (counts: StaffOverview) => setLine((l) => ({ ...l, counts })),
        'staff:games': (games: AdminGames) => setLine((l) => ({ ...l, games })),
      },
      onLive: (live) => {
        if (live) watch.back();
        else watch.lost();
        setLine((l) => (live ? { live } : { live, lastAt: l.live ? Date.now() : l.lastAt }));
      },
      // The server is there, it only did not let this page in
      onOver: () => watch.back(),
    });
    return () => {
      close();
      watch.back();
    };
  }, [mayListen]);

  const value = useMemo(
    () => ({ ...liveOf(line, isLost, overview), overview, recount: () => void reload() }),
    [line, isLost, overview, reload]
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
};

/** Above every section while the game servers are down. */
export const OfflineNote: React.FC = () => {
  const { offline, seenAt } = useLive();
  if (!offline) return null;
  return (
    <p role="status" data-testid="admin-offline" className="adm-card mb-4 px-4 py-3 flex items-center gap-2.5 text-sm font-bold">
      <TriangleAlert className="w-5 h-5 shrink-0 text-[#f0c662]" />
      <span>
        {t('سيرفر اللعب متوقف الحين، والباقي يشتغل عادي.')}
        {seenAt !== undefined && <span className={QUIET}> {t('آخر مرة كان شغّال: قبل {0}', span(Date.now() - seenAt))}</span>}
      </span>
    </p>
  );
};

/** Why a button for live games cannot be pressed. */
export const NeedsServer: React.FC = () =>
  useLive().offline ? <p role="status" className="text-sm font-bold text-[#f0c662]">{t('يحتاج سيرفر اللعب، وهو متوقف الحين.')}</p> : null;
