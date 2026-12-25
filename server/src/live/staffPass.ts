import { createHmac, hkdfSync } from 'node:crypto';
import { Router } from 'express';
import type { LiveGame, LivePass, StaffRole } from '@kammelhom/engine';
import { actorOf, may, type Actor } from '../admin/gate.js';
import type { AdminLog } from '../admin/log.js';
import { isSame } from '../auth/crypto.js';
import { fail, handle, sessionOf } from '../auth/http.js';
import { config } from '../config.js';
import { inBackground } from '../net/background.js';
import { inSeconds, type Db } from '../store/db.js';

// --- The pass ---

/** Proof for a game server that this session just asked to look at the live games. */
export interface StaffPass {
  userId: string;
  /** Where the session is in the database: the game server reads it again and again. */
  session: string;
  /** The one table to watch. Without it: the list of all. */
  roomId?: string;
  until: number;
}

const PASS_MS = 60_000;
/** A key of its own, so nothing else that is signed or sealed here can ever be a pass, or the other way round. */
const passKey = Buffer.from(hkdfSync('sha256', config.sessionSecret, '', 'kammelhom staff live pass', 32));
const sign = (text: string): string => createHmac('sha256', passKey).update(text).digest('base64url');

export function createPass(pass: Omit<StaffPass, 'until'>): string {
  const text = Buffer.from(JSON.stringify({ ...pass, until: Date.now() + PASS_MS } satisfies StaffPass)).toString('base64url');
  return `${text}.${sign(text)}`;
}

/** Null: not made here, or too old. */
export function readPass(pass: unknown): StaffPass | null {
  if (typeof pass !== 'string' || pass.length > 1000) return null;
  const [text, signature, ...more] = pass.split('.');
  if (!text || !signature || more.length > 0 || !isSame(signature, sign(text))) return null;
  const read = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as StaffPass;
  return read.until > Date.now() ? read : null;
}

/** Works without any game server. Whether the table exists and may be watched is up to the server that runs it. */
export function livePassRoutes(): Router {
  const router = Router();
  const isRoom = (v: unknown): v is string => typeof v === 'string' && /^[\p{L}\p{N}_-]{1,64}$/u.test(v);

  router.post('/live-pass', may('games'), (req, res, next) => (req.body?.roomId === undefined ? next() : may('watch')(req, res, next)), handle(async (req, res) => {
    const roomId: unknown = req.body?.roomId;
    if (roomId !== undefined && !isRoom(roomId)) return fail(res, 'INVALID');
    const { user, item } = sessionOf(req)!;
    res.json({ ok: true, pass: createPass({ userId: user.id, session: item.pk, roomId }) } satisfies LivePass & { ok: true });
  }));

  return router;
}

// --- What staff may see of the live games ---

/** A private table of friends, unlike ranked and quick play. Its code lets people in. */
export const isPersonal = (g: LiveGame): boolean => g.private && g.kind !== 'ranked' && g.kind !== 'quick';

export const mayWatch = (role: StaffRole, game: LiveGame): boolean => role !== 'moderator' || !isPersonal(game);

/** The tables of all servers. One that just moved can be on two of them. */
export const mergeGames = (answers: LiveGame[][]): LiveGame[] => [...new Map(answers.flat().map((g) => [g.id, g])).values()];

export const gamesFor = (role: StaffRole, games: LiveGame[]): LiveGame[] =>
  games.map((g) => (mayWatch(role, g) ? g : { ...g, id: '' }));

const DAY_MS = 86_400_000;
/** Before a match began there is only the code of its table, which others may get later. */
const WAITING_MS = 10 * 60_000;

/** Watching is written to the admin log once per game, however often and through whichever server it is asked for. */
export class Visits {
  private known = new Map<string, number>();

  constructor(private db: Db, private log: AdminLog) {}

  note(by: Actor, { id, record, kind }: LiveGame): void {
    const now = Date.now();
    const [sk, until] = record ? [record, now + DAY_MS] : [`table ${id}`, now + WAITING_MS];
    const key = `${by.id} ${sk}`;
    if ((this.known.get(key) ?? 0) > now) return;
    for (const [k, end] of this.known) if (end <= now) this.known.delete(k);
    this.known.set(key, until);
    const written = this.write({ pk: `VISIT#${by.id}`, sk, ttl: inSeconds(until) }, by, { action: 'watch', text: kind, game: record });
    written.catch(() => this.known.delete(key)); // the next look tries again
    inBackground(written, 'admin');
  }

  private async write(visit: { pk: string; sk: string; ttl: number }, by: Actor, entry: Parameters<AdminLog['line']>[1]): Promise<void> {
    if (await this.db.get(visit)) return;
    await this.db.write({ put: visit, expect: 'new' }, { put: this.log.line(by, entry), expect: 'new' });
  }
}
