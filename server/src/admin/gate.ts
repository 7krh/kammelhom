import type { Request, RequestHandler } from 'express';
import { STAFF_FRESH_MS, staffCan, type StaffAction, type StaffRole } from '@kammelhom/engine';
import { bearerOf, fail, sessionOf } from '../auth/http.js';
import { limitByAddress } from '../net/rateLimit.js';

/** Who works on the admin page right now. */
export interface Actor {
  id: string;
  role: StaffRole;
}

/** Goes in front of everything under /admin. To people without a role, nothing is there. */
export function adminDoor(): RequestHandler[] {
  return [
    (req, res, next) => (sessionOf(req)?.staffMethod ? next() : fail(res, 'NOT_FOUND')),
    limitByAddress('admin'),
    (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      // Only the page itself, with its cookie: a session of the Activity runs in a page of Discord
      const isOwnPage = !bearerOf(req) && (req.method === 'GET' || req.headers.origin !== undefined);
      if (isOwnPage) next();
      else fail(res, 'NOT_ALLOWED');
    },
  ];
}

/** Behind `may`, so there is always one. */
export function actorOf(req: Request): Actor {
  const { user, role } = sessionOf(req)!;
  return { id: user.id, role: role! };
}

export const isFresh = (req: Request): boolean => Date.now() - (sessionOf(req)?.item.staff?.at ?? 0) < STAFF_FRESH_MS;

export const may =
  (action: StaffAction): RequestHandler =>
  (req, res, next) => {
    const role = sessionOf(req)?.role;
    if (role && staffCan(role, action)) next();
    else fail(res, 'NOT_ALLOWED');
  };

/** For what cannot be undone easily: a forgotten open browser is not enough. */
export const fresh: RequestHandler = (req, res, next) => {
  if (isFresh(req)) next();
  else fail(res, 'FRESH_SIGN_IN');
};
