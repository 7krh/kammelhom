import { Cluster, Redis } from 'ioredis';
import type { Bus } from '../net/bus.js';
import type { QueueStore } from './queueStore.js';
import { KEEP_MS, type TableStore } from './tableStore.js';

/**
 * One hash per table: `o` owner, `u` end of its lease, `t` the saved table. The clock is always the
 * store's own, so servers with different clocks still agree on who owns a table.
 */
const NOW = `local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local owner = redis.call('HGET', KEYS[1], 'o')
`;

const SCRIPTS = {
  tableReserve: `${NOW}
if owner then return 0 end
redis.call('HSET', KEYS[1], 'o', ARGV[1], 'u', now + ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1`,
  tableTake: `${NOW}
if not owner then return {'missing'} end
if owner ~= ARGV[1] and tonumber(redis.call('HGET', KEYS[1], 'u')) > now then return {'busy', owner} end
local saved = redis.call('HGET', KEYS[1], 't')
if not saved then return {'missing'} end
redis.call('HSET', KEYS[1], 'o', ARGV[1], 'u', now + ARGV[2])
redis.call('PEXPIRE', KEYS[1], ${KEEP_MS})
return {'taken', saved}`,
  tableSave: `${NOW}
if owner and owner ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'o', ARGV[1], 'u', now + ARGV[2], 't', ARGV[3])
redis.call('PEXPIRE', KEYS[1], ${KEEP_MS})
return 1`,
  tableRenew: `${NOW}
if not owner then return 'missing' end
if owner ~= ARGV[1] then return 'lost' end
redis.call('HSET', KEYS[1], 'u', now + ARGV[2])
redis.call('PEXPIRE', KEYS[1], ${KEEP_MS})
return 'ok'`,
  tableRelease: `if redis.call('HGET', KEYS[1], 'o') == ARGV[1] then redis.call('HSET', KEYS[1], 'u', 0) end
return 1`,
  tableRemove: `if redis.call('HGET', KEYS[1], 'o') == ARGV[1] then redis.call('DEL', KEYS[1]) end
return 1`,
  /** `v` version, `t` text. */
  queueWrite: `if (redis.call('HGET', KEYS[1], 'v') or '0') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'v', ARGV[1] + 1, 't', ARGV[2])
return 1`,
};

type Commands = Record<keyof typeof SCRIPTS, (...args: (string | number)[]) => Promise<unknown>>;

export interface SharedLink {
  tables: TableStore;
  queue: QueueStore;
  /** Quick play. */
  quick: QueueStore;
  bus: Bus;
}

const EVERYONE = 'kammelhom:servers';
const inbox = (serverId: string) => `kammelhom:server:${serverId}`;
const key = (roomId: string) => `kammelhom:table:${roomId}`;

/** Live tables and messages between servers, in Valkey (or anything that speaks its protocol). */
export function connectValkey(url: string, cluster = false): SharedLink {
  const open = () => {
    const options = { maxRetriesPerRequest: 1, commandTimeout: 2000 };
    const { hostname: host, port, protocol } = new URL(url);
    const client = cluster
      ? new Cluster([{ host, port: Number(port || 6379) }], {
          // Keep the name instead of its address, because the certificate is for the name
          dnsLookup: (address, done) => done(null, address),
          redisOptions: { ...options, tls: protocol === 'rediss:' ? {} : undefined },
        })
      : new Redis(url, options);
    client.on('error', (err: Error) => console.error('[valkey]', err.message));
    return client;
  };
  const client = open();
  for (const [name, lua] of Object.entries(SCRIPTS)) client.defineCommand(name, { numberOfKeys: 1, lua });
  const run = client as unknown as Commands;
  // A connection that listens can do nothing else
  let listener: Redis | Cluster | null = null;

  const publish = (channel: string, message: object) => {
    client.publish(channel, JSON.stringify(message)).catch((err: Error) => {
      console.error('[valkey] message not sent:', err.message);
    });
  };

  const queueAt = (name: string): QueueStore => ({
    read: async () => {
      const [version, text] = await client.hmget(name, 'v', 't');
      return { text, version: Number(version ?? 0) };
    },
    write: async (text, version) => (await run.queueWrite(name, version, text)) === 1,
  });

  return {
    tables: {
      reserve: async (roomId, owner, leaseMs) => (await run.tableReserve(key(roomId), owner, leaseMs)) === 1,
      take: async (roomId, owner, leaseMs) => {
        const [kind, value] = (await run.tableTake(key(roomId), owner, leaseMs)) as string[];
        if (kind === 'taken') return { kind, table: value };
        return kind === 'busy' ? { kind, owner: value } : { kind: 'missing' };
      },
      save: async (roomId, owner, table, leaseMs) =>
        (await run.tableSave(key(roomId), owner, leaseMs, table)) === 1,
      renew: async (roomId, owner, leaseMs) =>
        (await run.tableRenew(key(roomId), owner, leaseMs)) as 'ok' | 'missing' | 'lost',
      release: async (roomId, owner) => void (await run.tableRelease(key(roomId), owner)),
      remove: async (roomId, owner) => void (await run.tableRemove(key(roomId), owner)),
    },
    queue: queueAt('kammelhom:queue2'),
    quick: queueAt('kammelhom:quick'),
    bus: {
      listen: (serverId, receive) => {
        listener = open();
        listener.on('message', (_channel, text) => receive(JSON.parse(text)));
        listener.subscribe(inbox(serverId), EVERYONE).catch((err: Error) => {
          console.error('[valkey] cannot listen:', err.message);
        });
      },
      send: (serverId, message) => publish(inbox(serverId), message),
      sendAll: (message) => publish(EVERYONE, message),
      close: () => {
        listener?.disconnect();
        client.quit().catch(() => client.disconnect());
      },
    },
  };
}
