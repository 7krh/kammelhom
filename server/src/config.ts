import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';

export const dataDir =
  process.env.DATA_DIR ?? (fs.existsSync('/data') ? '/data' : path.resolve(process.cwd(), '.kammelhom-data'));

/** Signs session tokens. Production must provide one; development keeps a generated one on disk. */
function loadSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv.length >= 32) return fromEnv;
  if (nodeEnv === 'production') {
    throw new Error('SESSION_SECRET must be set to at least 32 characters in production');
  }
  const file = path.join(dataDir, 'dev-session-secret');
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    const secret = randomBytes(32).toString('hex');
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, secret, { mode: 0o600 });
    } catch {
      // read-only disk: sessions simply end when the server restarts
    }
    return secret;
  }
}

export const config = {
  port: Number(process.env.PORT || 3001),
  nodeEnv,
  sessionSecret: loadSessionSecret(),
  /** Only Discord players may join (default in production until website accounts exist). */
  discordOnly: process.env.DISCORD_ONLY ? process.env.DISCORD_ONLY === 'true' : nodeEnv === 'production',
  /** How many proxies in front of the server are ours, so client addresses can be trusted. */
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  /** Shared by all game servers. Without it, this server works alone. */
  valkeyUrl: (process.env.VALKEY_URL || '').trim(),
  /** ElastiCache Serverless speaks the cluster protocol. */
  valkeyCluster: process.env.VALKEY_CLUSTER === 'true',
  /** Most tables one server runs. */
  maxTables: Number(process.env.MAX_TABLES || 500),
  /** After this long without a sign of life from its server, a table may be taken over by another. */
  tableLeaseMs: Number(process.env.TABLE_LEASE_MS || 6000),
  /** How long players have to come back after their table moved, before bots play for them. */
  tableReturnMs: Number(process.env.TABLE_RETURN_MS || 12_000),
  discordClientId: (process.env.DISCORD_CLIENT_ID || '').trim(),
  discordClientSecret: (process.env.DISCORD_CLIENT_SECRET || '').trim(),
};
