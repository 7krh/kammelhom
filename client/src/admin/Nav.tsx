import React from 'react';
import { DoorOpen } from 'lucide-react';
import { t } from '../i18n';
import { groupsFor, type Group, type Item } from './menu';
import { Button, Problem, useAction, useStaff } from './ui';
import { api } from '../online/api';
import { leaveAccount } from '../online/devSite';
import { href, useRoute, type Section } from './route';

export function useGroups(): Group[] {
  const { can, site } = useStaff();
  return groupsFor(can, site);
}
const useNow = (): Section => useRoute().section ?? 'overview';

/** The page of each group that was open last, so its tab leads back there. */
const last = new Map<string, Section>();

const Count: React.FC<{ reports: string }> = ({ reports }) =>
  reports !== '0' ? (
    <span className="adm-count">
      {reports}
      <span className="sr-only"> {t('بلاغات جديدة')}</span>
    </span>
  ) : null;
const hasReports = (items: Item[]) => items.some((i) => i.section === 'reports');

const SignOut: React.FC = () => {
  const { busy, error, run } = useAction();
  return (
    <>
      <Button kind="quiet" icon={<DoorOpen className="w-5 h-5" />} busy={busy} onClick={async () => (await run(api('POST', '/auth/logout'))) && void leaveAccount()} className="!justify-start !px-3 !gap-3">
        {t('تسجيل الخروج')}
      </Button>
      <Problem error={error} />
    </>
  );
};

/** Beside the page on a computer: everything one press away, in its groups. */
export const SideMenu: React.FC<{ reports: string }> = ({ reports }) => {
  const now = useNow();
  return (
    <nav aria-label={t('أقسام الإدارة')} className="adm-side hidden lg:flex flex-col gap-2">
      {useGroups().map(({ name, items }, i) => (
        <section key={name} aria-label={t(name)}>
          {i > 0 && <h2 className="adm-group">{t(name)}</h2>}
          <ul>
            {items.map((item) => (
              <li key={item.section}>
                <a href={href(item.section)} aria-current={item.section === now ? 'page' : undefined} className="adm-nav">
                  <item.icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{t(item.name)}</span>
                  {item.section === 'reports' && <Count reports={reports} />}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="mt-auto flex flex-col gap-2">
        <SignOut />
      </div>
    </nav>
  );
};

/** On a phone: the pages of the open group, above the page. The last group also has the way out. */
export const GroupTabs: React.FC<{ reports: string }> = ({ reports }) => {
  const now = useNow();
  const { id } = useRoute();
  const groups = useGroups();
  const group = groups.find((g) => g.items.some((i) => i.section === now));
  // One player, report or game has its own way back
  if (!group || (id !== undefined && id !== 'past')) return null;
  const isLast = group === groups[groups.length - 1];
  if (group.items.length < 2 && !isLast) return null;
  return (
    <nav aria-label={t(group.name)} className="adm-subs">
      {group.items.map((item) => (
        <a key={item.section} href={href(item.section)} aria-current={item.section === now ? 'page' : undefined} className="adm-sub">
          {t(item.name)}
          {item.section === 'reports' && <Count reports={reports} />}
        </a>
      ))}
      {isLast && <span className="adm-out ms-auto"><SignOut /></span>}
    </nav>
  );
};

/** Under the thumb on a phone: the groups. */
export const BottomBar: React.FC<{ reports: string }> = ({ reports }) => {
  const now = useNow();
  return (
    <nav aria-label={t('أقسام الإدارة')} className="adm-bottom lg:hidden">
      {useGroups().map(({ name, icon: Icon, items }) => {
        const isOpen = items.some((i) => i.section === now);
        if (isOpen) last.set(name, now);
        const to = items.find((i) => i.section === last.get(name)) ?? items[0];
        return (
          <a key={name} href={href(to.section)} aria-current={isOpen ? 'page' : undefined} className="adm-tab">
            <span className="relative">
              <Icon className="w-5 h-5" aria-hidden="true" />
              {hasReports(items) && <Count reports={reports} />}
            </span>
            {t(name)}
          </a>
        );
      })}
    </nav>
  );
};
