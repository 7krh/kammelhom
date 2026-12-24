import type { IncomingMessage } from 'node:http';
import type { AdminNetwork } from '@kammelhom/engine';
import { keyedHash } from '../auth/crypto.js';
import { inSeconds, type Db, type Item } from '../store/db.js';
import { addressOf } from './address.js';

/** The privacy page says so too. */
const KEPT_MS = 30 * 86_400_000;
const DAY_MS = 86_400_000;
/** More people than this on one network say nothing: a mobile company or a university. */
const SHOWN = 10;

interface NetworkItem extends Item { userId: string; country?: string; firstAt: number; lastAt: number }

const usedBy = (userId: string) => `NETS#${userId}`;
const networkKey = (code: string) => `NET#${code}`;

/** Players of the Activity all come through Discord's servers, which says nothing about them. */
const isFromDiscord = ({ headers }: IncomingMessage) => /\.discordsays\.com$/.test(headers.origin ?? '');

/** From which networks each account played, for 30 days. The address itself is never kept, only a code made from it. */
export class Networks {
  private noted = new Map<string, number>();

  constructor(private db: Db) {}

  /** Never throws and never waits: playing must not depend on it. */
  note(userId: string, req: IncomingMessage): void {
    if (isFromDiscord(req)) return;
    const code = keyedHash(`network:${addressOf(req)}`).slice(0, 20);
    const country = String(req.headers['cloudfront-viewer-country'] ?? '');
    const [now, mark] = [Date.now(), `${userId} ${code}`];
    if ((this.noted.get(mark) ?? 0) > now - DAY_MS) return;
    if (this.noted.size > 5000) this.noted.clear();
    this.noted.set(mark, now);
    this.save(userId, code, /^[A-Z]{2}$/.test(country) ? country : undefined, now).catch((err: Error) => {
      this.noted.delete(mark);
      console.error('[networks] not saved:', err.message);
    });
  }

  private async save(userId: string, code: string, country: string | undefined, now: number): Promise<void> {
    const key = { pk: usedBy(userId), sk: code };
    const before = await this.db.get<NetworkItem>(key);
    const item: NetworkItem = {
      ...key,
      gpk: networkKey(code),
      gsk: userId,
      ttl: inSeconds(now + KEPT_MS),
      userId,
      ...(country && { country }),
      firstAt: before?.firstAt ?? now,
      lastAt: now,
    };
    await this.db.write({ put: item });
  }

  private async items(userId: string): Promise<NetworkItem[]> {
    return (await this.db.query<NetworkItem>(usedBy(userId), { limit: 50 })).items;
  }

  /** Newest first, each with the other accounts on it. */
  async of(userId: string): Promise<(Omit<AdminNetwork, 'others'> & { others: string[] })[]> {
    const items = (await this.items(userId)).sort((a, b) => b.lastAt - a.lastAt).slice(0, 10);
    return Promise.all(items.map(async ({ sk, country, firstAt, lastAt }) => {
      const { items: all } = await this.db.queryIndex<NetworkItem>(networkKey(sk), { limit: SHOWN + 2 });
      const others = all.map((i) => i.userId).filter((id) => id !== userId);
      return { country, firstAt, lastAt, others: others.slice(0, SHOWN), crowded: others.length > SHOWN };
    }));
  }

  async shared(a: string, b: string): Promise<boolean> {
    const [mine, theirs] = await Promise.all([this.items(a), this.items(b)]);
    return mine.some((i) => theirs.some((j) => j.sk === i.sk));
  }
}

/** For the player's own download. */
export async function networksFor(db: Db, userId: string): Promise<Record<string, unknown>[]> {
  const { items } = await db.query<NetworkItem>(usedBy(userId));
  return items.map(({ sk: network, country, firstAt, lastAt }) => ({ sk: 'NETWORK', network, country, firstAt, lastAt }));
}

export async function forgetNetworks(db: Db, userId: string): Promise<void> {
  for (;;) {
    const { items } = await db.query<NetworkItem>(usedBy(userId), { limit: 50 });
    if (items.length === 0) return;
    await db.write(...items.map(({ pk, sk }) => ({ remove: { pk, sk } })));
  }
}
