/**
 * Registers Discord's PRIMARY_ENTRY_POINT command (`type: 4`, `handler: 2`)
 * so the "Launch / Play" button appears on the Activity card in Discord.
 *
 * Usage:
 *   $env:DISCORD_BOT_TOKEN="YOUR_BOT_TOKEN"
 *   node scripts/register-discord-entrypoint.mjs <APPLICATION_ID>
 */
const appId = (process.argv[2] || process.env.DISCORD_CLIENT_ID || '').trim();
const botToken = (process.env.DISCORD_BOT_TOKEN || '').trim();

if (!appId || !botToken) {
  console.error(
    'Usage:\n  $env:DISCORD_BOT_TOKEN="YOUR_BOT_TOKEN"\n  node scripts/register-discord-entrypoint.mjs <APPLICATION_ID>'
  );
  process.exit(1);
}

const url = `https://discord.com/api/v10/applications/${appId}/commands`;
const payload = {
  name: 'launch',
  description: 'ابدأ لعبة بلوت كمّلهم',
  type: 4, // PRIMARY_ENTRY_POINT
  handler: 2, // DISCORD_LAUNCH_ACTIVITY
  integration_types: [0, 1], // Guild Install + User Install
  contexts: [0, 1, 2], // Guild + Bot DM + Private Channel
};

const res = await fetch(url, {
  method: 'POST',
  headers: {
    Authorization: `Bot ${botToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(payload),
});

const text = await res.text();
if (!res.ok) {
  console.error(`❌ Discord API error (${res.status}): ${text}`);
  process.exit(1);
}

console.log('✅ Registered PRIMARY_ENTRY_POINT (Launch) command successfully!');
console.log(text);
console.log('\nNow press Ctrl+R inside Discord and open the Activity again.');
