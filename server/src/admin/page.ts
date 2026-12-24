import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';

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

/** Also for the file itself, which odd spellings of its address can still reach. */
export function guardPage(res: Response): void {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Security-Policy', POLICY);
  res.setHeader('X-Robots-Tag', 'noindex');
}

/** The admin page at /admin. The parts of its address after `#` stay in the browser. */
export function adminPage(clientDistPath: string): Router {
  const router = Router();
  const file = path.join(clientDistPath, 'admin.html');
  if (!fs.existsSync(file)) return router;
  const page = fs.readFileSync(file, 'utf8');

  router.get(['/admin', '/admin.html'], (req, res) => {
    // With a slash at the end the page would look for its files in the wrong place
    if (req.path !== '/admin') return res.redirect('/admin');
    guardPage(res);
    res.type('html').send(page);
  });
  router.get('/admin/*', (_req, res) => res.redirect('/admin'));
  return router;
}
