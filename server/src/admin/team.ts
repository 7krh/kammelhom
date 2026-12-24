import { Router } from 'express';
import { STAFF_RANKS, type TeamCandidate, type TeamMember } from '@kammelhom/engine';
import { fail, handle } from '../auth/http.js';
import { heldRole, loginOf, type StaffPost } from '../auth/staff.js';
import { config } from '../config.js';
import { profileKey, TEAM, type Accounts, type LinkedMethod, type Profile } from '../store/accounts.js';
import type { Db, Item } from '../store/db.js';
import { alertOwner } from './alerts.js';
import { actorOf, fresh, may } from './gate.js';
import { personOf, type AdminLog } from './log.js';

/** A role is tied to one login. Discord first: the dev site knows people only by that. */
const loginFor = ({ methods }: Profile): (LinkedMethod & { method: 'discord' | 'google' }) | undefined =>
  (methods.find((m) => m.method === 'discord') ?? methods.find((m) => m.method === 'google')) as ReturnType<typeof loginFor>;

export function teamRoutes(db: Db, accounts: Accounts, log: AdminLog): Router {
  const router = Router();
  router.use('/team', may('team'));

  async function members(): Promise<TeamMember[]> {
    const { items } = await db.query<Item>(TEAM, { limit: 100 });
    const profiles = await Promise.all(items.map((i) => accounts.get(i.sk)));
    const staff = profiles.filter((p): p is Profile & { staff: StaffPost } => p?.staff !== undefined);
    return Promise.all(
      staff.map(async (p) => ({
        ...personOf(p.userId, p),
        role: p.staff.role,
        since: p.staff.since,
        by: (await accounts.get(p.staff.by))?.displayName ?? '',
      }))
    );
  }

  router.get('/team', handle(async (_req, res) => {
    res.json({ ok: true, members: await members() });
  }));

  router.get('/team/find', handle(async (req, res) => {
    const id = String(req.query.id ?? '').trim();
    const profile = id ? await accounts.get(id) : null;
    if (!profile || profile.deleteAt !== undefined) return fail(res, 'NOT_FOUND');
    const login = loginFor(profile);
    const person: TeamCandidate = {
      ...personOf(id, profile),
      login: login ? { method: login.method, id: login.subject, label: login.label } : null,
      moved: Boolean(profile.staff && profile.staff.login !== (login && loginOf(login))) || undefined,
      role: heldRole(profile),
    };
    res.json({ ok: true, person });
  }));

  router.post('/team', fresh, handle(async (req, res) => {
    if (config.developersOnly) return fail(res, 'NOT_ALLOWED'); // dev learns roles from the real site
    const { id, role, login: seen } = (req.body ?? {}) as { id?: unknown; role?: unknown; login?: unknown };
    const isRole = role === null || (role !== 'owner' && (STAFF_RANKS as readonly unknown[]).includes(role));
    if (typeof id !== 'string' || !isRole) return fail(res, 'INVALID');
    const actor = actorOf(req);
    for (let i = 0; i < 10; i++) {
      const profile = await accounts.get(id);
      if (!profile || profile.deleteAt !== undefined) return fail(res, 'NOT_FOUND');
      if (heldRole(profile) === 'owner') return fail(res, 'NOT_ALLOWED');
      const login = loginFor(profile);
      if (role && !login) return fail(res, 'INVALID');
      // A role never moves to another login by itself: whoever took over the account would get it
      if (role && profile.staff && profile.staff.login !== loginOf(login!)) return fail(res, 'NOT_ALLOWED');
      if (role && login!.subject !== seen) return fail(res, 'ALREADY_DONE');
      const staff = role ? { role: role as StaffPost['role'], login: loginOf(login!), since: Date.now(), by: actor.id } : undefined;
      const isDone = await db.write(
        { put: { ...profile, staff, ...profileKey(id) } as Profile, expect: profile.v! },
        role ? { put: { pk: TEAM, sk: id } } : { remove: { pk: TEAM, sk: id } },
        { put: log.line(actor, { action: 'role', about: id, role: role as StaffPost['role'] | null }), expect: 'new' }
      );
      if (!isDone) continue;
      alertOwner(`👥 ${profile.displayName}: ${role ?? 'removed from the team'}`);
      return void res.json({ ok: true, members: await members() });
    }
    fail(res, 'UNAVAILABLE');
  }));

  return router;
}
