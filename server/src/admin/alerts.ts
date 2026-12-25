import { config } from '../config.js';
import { inBackground } from '../net/background.js';
import { discordCaller } from '../discord/rest.js';

/** Tells the owner on Discord, without the names of players. Never throws and nobody waits for it. */
export function alertOwner(text: string): void {
  const { discordBotToken: token, discordStaffChannel: channel } = config;
  if (!token || !channel) return;
  const message = { content: text, allowed_mentions: { parse: [] } };
  inBackground(discordCaller(token)('POST', `/channels/${channel}/messages`, message), 'admin alert');
}
