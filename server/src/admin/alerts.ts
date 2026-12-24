import { config } from '../config.js';
import { discordCaller } from '../discord/rest.js';

/** Tells the owner on Discord, without the names of players. Never throws and nobody waits for it. */
export function alertOwner(text: string): void {
  const { discordBotToken: token, discordStaffChannel: channel } = config;
  if (!token || !channel) return;
  discordCaller(token)('POST', `/channels/${channel}/messages`, { content: text, allowed_mentions: { parse: [] } }).catch(
    (err: Error) => console.error('[admin] alert not sent:', err.message)
  );
}
