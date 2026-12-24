import React, { useEffect, useState } from 'react';
import {
  Activity, CalendarDays, ChartColumn, DoorOpen, Ellipsis, FlaskConical, Flag, History, Megaphone, ShieldCheck, Spade, Users,
  type LucideIcon,
} from 'lucide-react';
import type { StaffAction } from '@kammelhom/engine';
import { t } from '../i18n';
import { LobbyDialog } from '../components/lobby/LobbyParts';
import { Button, Problem, useAction, useStaff } from './ui';
import { signOut } from './Gate';
import { href, useRoute, type Section } from './route';

interface Item { section: Section; name: string; icon: LucideIcon; needs?: StaffAction }
const ITEMS: Item[] = [
  { section: 'overview', name: 'نظرة عامة', icon: ChartColumn, needs: 'overview' },
  { section: 'reports', name: 'البلاغات', icon: Flag, needs: 'reports' },
  { section: 'players', name: 'اللاعبين', icon: Users, needs: 'players' },
  { section: 'games', name: 'الجلسات', icon: Spade, needs: 'games' },
  { section: 'seasons', name: 'المواسم', icon: CalendarDays, needs: 'seasons' },
  { section: 'site', name: 'الموقع', icon: Megaphone, needs: 'site' },
  { section: 'health', name: 'السيرفرات', icon: Activity, needs: 'health' },
  { section: 'team', name: 'الفريق', icon: ShieldCheck, needs: 'team' },
  { section: 'history', name: 'السجل', icon: History },
  { section: 'tools', name: 'أدوات التجربة', icon: FlaskConical, needs: 'tools' },
];

/** The sections this person may open. The history is for everyone: without `log` it holds only their own actions. The test tools exist only on dev. */
export function useItems(): Item[] {
  const { can, site } = useStaff();
  return ITEMS.filter((i) => (!i.needs || can(i.needs)) && (i.section !== 'tools' || site === 'dev'));
}

const Count: React.FC<{ item: Item; reports: string }> = ({ item, reports }) =>
  item.section === 'reports' && reports !== '0' ? (
    <span className="adm-count">
      {reports}
      <span className="sr-only"> {t('بلاغات جديدة')}</span>
    </span>
  ) : null;

const SignOut: React.FC = () => {
  const { busy, error, run } = useAction();
  return (
    <>
      <Button kind="quiet" icon={<DoorOpen className="w-5 h-5" />} busy={busy} onClick={() => void run(signOut())} className="!justify-start !px-3 !gap-3">
        {t('تسجيل الخروج')}
      </Button>
      <Problem error={error} />
    </>
  );
};

const Links: React.FC<{ items: Item[]; reports: string }> = ({ items, reports }) => {
  const { section } = useRoute();
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={item.section}>
          <a href={href(item.section)} aria-current={item.section === (section ?? 'overview') ? 'page' : undefined} className="adm-nav">
            <item.icon className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="flex-1">{t(item.name)}</span>
            <Count item={item} reports={reports} />
          </a>
        </li>
      ))}
    </ul>
  );
};

/** Beside the page on a computer. */
export const SideMenu: React.FC<{ reports: string }> = ({ reports }) => (
  <nav aria-label={t('أقسام الإدارة')} className="adm-side hidden lg:flex flex-col gap-3">
    <Links items={useItems()} reports={reports} />
    <div className="mt-auto flex flex-col gap-2">
      <SignOut />
    </div>
  </nav>
);

/** Under the thumb on a phone. What does not fit is behind "more". */
export const BottomBar: React.FC<{ reports: string }> = ({ reports }) => {
  const items = useItems();
  const { section, id } = useRoute();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [section, id]);
  const now = section ?? 'overview';
  const shown = items.slice(0, 3);
  const rest = items.slice(3);
  return (
    <nav aria-label={t('أقسام الإدارة')} className="adm-bottom lg:hidden">
      {shown.map((item) => (
        <a key={item.section} href={href(item.section)} aria-current={item.section === now ? 'page' : undefined} className="adm-tab">
          <span className="relative">
            <item.icon className="w-5 h-5" aria-hidden="true" />
            <Count item={item} reports={reports} />
          </span>
          {t(item.name)}
        </a>
      ))}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-current={rest.some((i) => i.section === now) ? 'page' : undefined}
        onClick={() => setOpen(true)}
        className="adm-tab cursor-pointer"
      >
        <Ellipsis className="w-5 h-5" aria-hidden="true" />
        {t('المزيد')}
      </button>
      {open && (
        <LobbyDialog title={t('المزيد')} testId="admin-more" maxWidth="max-w-sm" onClose={() => setOpen(false)}>
          {/* Pressing the page that is already open changes no address */}
          <div className="flex flex-col gap-1" onClick={(e) => (e.target as Element).closest('a') && setOpen(false)}>
            <Links items={rest} reports={reports} />
            <SignOut />
          </div>
        </LobbyDialog>
      )}
    </nav>
  );
};
