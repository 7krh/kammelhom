import type { SiteState } from '@kammelhom/engine';
import { api, type Answer } from '../online/api';

export type SavedSite = { site: SiteState };
export type PartProps = { site: SiteState; onSaved: () => void };
/** Changes one part, and keeps what somebody else changed in the others meanwhile. */
export type Change = (site: SiteState) => Partial<SiteState>;

export async function putSite(change: Change): Promise<Answer<SavedSite>> {
  const now = await api<SavedSite>('GET', '/admin/site');
  return now.ok ? api<SavedSite>('PUT', '/admin/site', { ...now.site, ...change(now.site) }) : now;
}
