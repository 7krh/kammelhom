import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';

/** A setting from the environment. A secret nobody filled in yet holds the word "unset". */
const setting = (name: string): string => {
  const value = (process.env[name] || '').trim();
  return value === 'unset' ? '' : value;
};

const idsIn = (name: string) => new Set(setting(name).split(',').map((id) => id.trim()).filter(Boolean));

/** The address of a site, without a slash at the end. */
const siteIn = (name: string) => setting(name).replace(/\/+$/, '');

export const dataDir =
  process.env.DATA_DIR ?? (fs.existsSync('/data') ? '/data' : path.resolve(process.cwd(), '.kammelhom-data'));

/** Key for hashes of codes and addresses. Production must provide one; development keeps a generated one on disk. */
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
  /** The commit this server was built from. */
  release: setting('RELEASE') || 'dev',
  sessionSecret: loadSessionSecret(),
  /** The DynamoDB table. Without it, everything is kept in a file in `dataDir`. */
  tableName: setting('TABLE_NAME'),
  /** Where players open the website. Sign-in sends them back here. */
  publicUrl: (setting('PUBLIC_URL') || (nodeEnv === 'development' ? 'http://localhost:5173' : '')).replace(/\/+$/, ''),
  /** Only Discord players may join (default in production). */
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
  /** When ranked is open, in Riyadh time, such as "20-24". Empty: always. */
  rankedHours: process.env.RANKED_HOURS || '',
  /** All ranked matches use one rule mode: `qayd` or `guided`. */
  rankedRules: process.env.RANKED_RULES === 'guided' ? ('guided' as const) : ('qayd' as const),
  /** Length of a season that started by itself. */
  seasonMonths: Number(process.env.SEASON_MONTHS || 3),
  discordClientId: setting('DISCORD_CLIENT_ID'),
  discordClientSecret: setting('DISCORD_CLIENT_SECRET'),
  /** The helper in the game's own Discord server: the app's bot token, and the ids of the server and its updates channel. */
  discordBotToken: setting('DISCORD_BOT_TOKEN'),
  discordServer: setting('DISCORD_SERVER'),
  discordUpdatesChannel: setting('DISCORD_UPDATES_CHANNEL'),
  googleClientId: setting('GOOGLE_CLIENT_ID'),
  googleClientSecret: setting('GOOGLE_CLIENT_SECRET'),
  /** Sends the mail, through Amazon SES. Without it, players cannot sign in by email. */
  mailFrom: setting('MAIL_FROM'),
  /** Problem reports become issues here (`owner/name`). Without a token they wait in the database. */
  githubRepo: setting('GITHUB_REPO'),
  githubToken: setting('GITHUB_ISSUES_TOKEN'),
  /** For the real site: lets the owner turn the dev site on and off, which a GitHub job does. */
  githubSwitchToken: setting('GITHUB_SWITCH_TOKEN'),
  /** Shows a link to the code below the menu. Set it only when the repository is public. */
  sourceUrl: setting('SOURCE_URL'),
  /** Who owns the game, such as `discord:123,google:456`: one person's logins. Everyone else gets a role in the admin page. */
  ownerLogins: idsIn('OWNER_LOGINS'),
  /** A channel only the owner sees: new roles, and staff who punish too much. */
  discordStaffChannel: setting('DISCORD_STAFF_CHANNEL'),
  /** SQS queues. Orders go from the website to the game servers, jobs to the worker. Without one the server does it itself. */
  ordersQueueUrl: setting('ORDERS_QUEUE_URL'),
  jobsQueueUrl: setting('JOBS_QUEUE_URL'),
  /** CloudFront shows it to the Lambdas, so nobody can go around it. */
  edgeSecret: setting('EDGE_SECRET'),
  /** For the dev site: only people with a pass from the real site get in. */
  developersOnly: process.env.DEVELOPERS_ONLY === 'true',
  realSite: siteIn('REAL_SITE_URL'),
  /** For the real site: owner, admins and testers get passes for the dev site. */
  devSite: siteIn('DEV_SITE_URL'),
  /** `cluster/service`: what the owner's restart button starts again. Only on the admin Lambda. */
  restartService: setting('RESTART_SERVICE'),
  /** For the dev site: the page where it is woken up. */
  wakePage: setting('WAKE_PAGE'),
};
