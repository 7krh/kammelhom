import React, { Suspense, useEffect, useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import { playerName } from '../online/text';
import { t, useLang } from '../i18n';
import { lazy } from '../lazy';
import { BusyLine } from '../components/BusyLine';
import { LiveProvider, OfflineNote, useLive } from './live';
import { GAME, Gate, LanguageButton } from './Gate';
import { BottomBar, GroupTabs, SideMenu, useGroups, type Counts } from './Nav';
import { Search } from './Search';
import { Button, Empty, Loading, Page, RoleMark, Toast, useStaff } from './ui';
import { useRoute, type Section } from './route';

type View = React.ComponentType<{ id?: string }>;
// Not there yet in every version
const tools = import.meta.glob<{ default: View }>('./sections/Tools.tsx')['./sections/Tools.tsx'];

const LISTS: Partial<Record<Section, View>> = {
  overview: lazy(() => import('./sections/Overview')),
  reports: lazy(() => import('./sections/Reports')),
  support: lazy(() => import('./sections/Support')),
  players: lazy(() => import('./sections/Players')),
  games: lazy(() => import('./sections/Games')),
  seasons: lazy(() => import('./sections/Seasons')),
  site: lazy(() => import('./sections/Site')),
  health: lazy(() => import('./sections/Health')),
  team: lazy(() => import('./sections/Team')),
  history: lazy(() => import('./sections/History')),
  tools: tools && lazy(tools),
};
/** Sections that show one of their list on a page of its own. */
const DETAILS: Partial<Record<Section, View>> = {
  reports: lazy(() => import('./sections/Report')),
  support: lazy(() => import('./sections/Ticket')),
  players: lazy(() => import('./sections/Player')),
  games: lazy(() => import('./sections/GamePage')),
};

/** A part that did not load, usually because a new version came out meanwhile. */
class Broken extends React.Component<{ children: React.ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div role="alert" className="adm-card p-5 flex flex-col items-center gap-4 text-center text-base font-semibold">
        {t('ما قدرنا نفتح هذي الصفحة. يمكن نزلت نسخة جديدة.')}
        <Button kind="main" onClick={() => window.location.reload()}>{t('حمّل الصفحة من جديد')}</Button>
      </div>
    );
  }
}

const Header: React.FC = () => {
  const me = useStaff();
  return (
    <header className="adm-header topbar-surface">
      {me.site === 'dev' && <div className="adm-dev">{t('هذا موقع التجربة، مو الأصلي')}</div>}
      <div className="flex items-center gap-2 sm:gap-3 px-3 lg:px-5 min-h-14">
        <span className="min-w-0 text-base sm:text-lg font-bold truncate">{t('إدارة كمّلهم')}</span>
        <span className="flex-1 flex justify-end lg:justify-center"><Search /></span>
        <bdi className="hidden sm:block max-w-48 truncate text-sm font-bold">{playerName(me.name)}</bdi>
        <RoleMark role={me.role} />
        <LanguageButton className="!px-2" />
        <Button href={GAME} icon={<ExternalLink className="w-4 h-4" />} aria-label={t('افتح اللعبة')} className="!px-3">
          <span className="hidden sm:inline">{t('افتح اللعبة')}</span>
        </Button>
      </div>
    </header>
  );
};

const Shell: React.FC = () => {
  const { section, id } = useRoute();
  const now = section ?? 'overview';
  const allowed = useGroups().some((g) => g.items.some((i) => i.section === now));
  const { can } = useStaff();
  const { overview: data, recount } = useLive();
  const counts: Counts = {
    reports: data && can('reports') ? { n: data.reports, more: data.moreReports } : undefined,
    support: data?.tickets ? { n: data.tickets } : undefined,
  };

  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    // A deciding click or an opened page may have changed the count
    if (!first.current) {
      recount();
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
    }
    first.current = false;
  }, [now, id]);

  const View = (id !== undefined && DETAILS[now]) || LISTS[now];
  return (
    <>
      <a href="#main" className="adm-skip" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>
        {t('روح للمحتوى')}
      </a>
      <Header />
      <div className="adm-body">
        <SideMenu counts={counts} />
        <main ref={main} id="main" tabIndex={-1} className="adm-main">
          <GroupTabs counts={counts} />
          <OfflineNote />
          <Broken key={`${now}/${id ?? ''}`}>
            {allowed && View ? (
              <Suspense fallback={<Loading />}>
                <View id={id} />
              </Suspense>
            ) : (
              <Page title={t('لوحة الإدارة')}>
                <div className="adm-card"><Empty>{t('هذي الصفحة مو متاحة لك')}</Empty></div>
              </Page>
            )}
          </Broken>
        </main>
      </div>
      <BottomBar counts={counts} />
      <Toast />
    </>
  );
};

const AdminApp: React.FC<{ signInFailed: boolean }> = ({ signInFailed }) => {
  useLang();
  return (
    <>
      <Gate signInFailed={signInFailed}>
        <LiveProvider>
          <Shell />
        </LiveProvider>
      </Gate>
      <BusyLine />
    </>
  );
};
export default AdminApp;
