import fs from 'node:fs';
import path from 'node:path';
import type { RequestHandler, Response } from 'express';
import type { developersOnly } from '../auth/developers.js';
import { sessionOf } from '../auth/http.js';
import { config } from '../config.js';

/** Nothing from elsewhere may run in it, and no other page may show it inside itself. */
const POLICY = [
  "default-src 'self'",
  "img-src 'self' data: https://cdn.discordapp.com https://*.googleusercontent.com",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export interface Pages {
  admin: string;
  notFound: string;
}

/** From the built client, or from beside the packed Lambda. */
export function readPages(folder: string): Pages {
  const read = (name: string) => {
    const file = path.join(folder, name);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : 'Not found';
  };
  return { admin: read('admin.html'), notFound: read('404.html') };
}

/** The same as gate.js answers for an address that does not exist. */
export function sendNotFound(res: Response, { notFound }: Pages): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.status(404).type('html').send(notFound);
}

/** Where staff go when their role has to be proven again. The `signin` stops a second round with a wrong login. */
export const DEV_STAFF_SIGN_IN = `/api/door/start?staff=1&to=${encodeURIComponent('/admin?signin=done')}`;

/**
 * The admin page at /admin. Whoever has no role gets the same page as at any wrong address. The parts of
 * its address after `#` stay in the browser.
 */
export const adminPage = (pages: Pages, door: ReturnType<typeof developersOnly> | null): RequestHandler => (req, res) => {
  const session = sessionOf(req);
  res.setHeader('Cache-Control', 'no-store');
  if (door && !door.mayEnter(req.headers, session ?? null)) return res.redirect('/api/door/start?to=%2Fadmin');
  if (session?.role) {
    res.setHeader('Content-Security-Policy', POLICY);
    res.setHeader('X-Robots-Tag', 'noindex');
    return void res.type('html').send(pages.admin);
  }
  if (session?.staffMethod && req.query.signin === undefined) {
    return res.redirect(config.developersOnly ? DEV_STAFF_SIGN_IN : `/api/auth/${session.staffMethod}/start?staff=1`);
  }
  sendNotFound(res, pages);
};
