import { useSyncExternalStore } from 'react';
import { openApiPage } from '../discord/sdk';

export const SECTIONS = [
  'overview', 'reports', 'support', 'players', 'games', 'seasons', 'site', 'health', 'team', 'history', 'tools',
] as const;
export type Section = (typeof SECTIONS)[number];
/** `section` is null when the address names none, or one that does not exist. */
export interface Route { section: Section | null; id?: string }

function read(hash: string): Route {
  const [name, id] = hash.replace(/^#\/?/, '').split('/');
  const section = SECTIONS.find((s) => s === name) ?? null;
  if (!section || !id) return { section };
  try {
    return { section, id: decodeURIComponent(id) };
  } catch {
    return { section };
  }
}

const listen = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

/** The page in the address, such as `#/players/<id>`. */
export const useRoute = (): Route => read(useSyncExternalStore(listen, () => window.location.hash));

export const href = (section: Section, id?: string) =>
  `#/${section}${id === undefined ? '' : `/${encodeURIComponent(id)}`}`;
export const go = (section: Section, id?: string) => void (window.location.hash = href(section, id));

const BACK_KEY = 'kammelhom_admin_page';

export type SignInWay = 'discord' | 'google' | 'door';
/** Leaves for the staff sign-in, and remembers the page to come back to. */
export function startSignIn(way: SignInWay): void {
  sessionStorage.setItem(BACK_KEY, window.location.hash);
  void openApiPage(way === 'door' ? `/door/start?staff=1&to=${encodeURIComponent('/admin?signin=done')}` : `/auth/${way}/start?staff=1`);
}

/** Before the first render: back to the page from before the sign-in. True when that sign-in failed. */
export function comeBack(): boolean {
  const { hash, pathname, search } = window.location;
  const failed = new URLSearchParams(search).get('signin') === 'failed';
  const before = sessionStorage.getItem(BACK_KEY) ?? '';
  // After a failure it stays, for the next try
  if (!failed) sessionStorage.removeItem(BACK_KEY);
  window.history.replaceState(null, '', pathname + (hash || before));
  return failed;
}
