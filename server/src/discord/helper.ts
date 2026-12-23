import { config } from '../config.js';
import type { Db } from '../store/db.js';
import { Greeter } from './greeter.js';
import { announceUpdates } from './news.js';
import { discordCaller } from './rest.js';

/** A new version may still be taken back in its first minutes. */
const ANNOUNCE_AFTER_MS = 3 * 60_000;

/** The game's own helper in its Discord server: it posts what changed and welcomes new members. Off without a token. */
export function startDiscordHelper(db: Db): { close(): void } {
  const { discordBotToken: token, discordServer, discordUpdatesChannel } = config;
  if (!token || !discordServer) return { close() {} };
  const call = discordCaller(token);
  const greeter = new Greeter({ token, call, db, serverId: discordServer });
  greeter.start();
  const news = setTimeout(() => {
    if (!discordUpdatesChannel) return;
    announceUpdates({ call, db, channelId: discordUpdatesChannel }).catch((err: Error) =>
      console.error('[discord] updates not posted:', err.message)
    );
  }, ANNOUNCE_AFTER_MS);
  return {
    close() {
      clearTimeout(news);
      greeter.close();
    },
  };
}
