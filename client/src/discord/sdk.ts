export interface DiscordIdentity {
  inDiscord: boolean;
  /** True in production when opened outside Discord (shows Discord-only gate). */
  discordOnlyBlocked: boolean;
  /** Signed by the server; proves who this player is. Null only when blocked. */
  session: string | null;
  username: string;
  avatarUrl?: string;
  instanceId?: string;
}

export function isRunningInsideDiscord(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has('frame_id') && params.has('instance_id');
}

async function fetchRuntimeConfig(inDiscord: boolean): Promise<{
  discordClientId: string | null;
  discordOnly: boolean;
}> {
  const url = inDiscord ? '/.proxy/api/config' : '/api/config';
  try {
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as {
        discordClientId?: string | null;
        discordOnly?: boolean;
      };
      return {
        discordClientId: data.discordClientId?.trim() || null,
        discordOnly: Boolean(data.discordOnly),
      };
    }
  } catch {
    // ignore fetch error; fall back to defaults
  }
  return { discordClientId: null, discordOnly: false };
}

const SESSION_KEY = 'kammelhom_session';

/** Continues this browser's guest session, or starts a new one. */
async function guestSession(inDiscord: boolean): Promise<string> {
  const res = await fetch(inDiscord ? '/.proxy/api/session' : '/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: localStorage.getItem(SESSION_KEY) }),
  });
  if (!res.ok) throw new Error(`Guest session HTTP ${res.status}`);
  const { session } = (await res.json()) as { session: string };
  localStorage.setItem(SESSION_KEY, session);
  return session;
}

/**
 * Signs the player in: with Discord inside a Discord Activity, otherwise as a guest.
 * Throws when sign-in fails, so nobody plays without a session.
 */
export async function initDiscordIdentity(): Promise<DiscordIdentity> {
  const inDiscord = isRunningInsideDiscord();
  // Asked together with the config to open the menu sooner
  const guest = inDiscord ? null : guestSession(false);
  guest?.catch(() => {}); // refused when only Discord players may join
  const runtimeConfig = await fetchRuntimeConfig(inDiscord);
  const params = new URLSearchParams(window.location.search);

  if (!inDiscord) {
    const forcePreviewGate = params.get('preview') === 'discord-gate';
    const blocked = forcePreviewGate || runtimeConfig.discordOnly;
    return {
      inDiscord: false,
      discordOnlyBlocked: blocked,
      session: blocked ? null : await guest,
      username: 'أبو محمد',
    };
  }

  const clientId =
    (import.meta.env.VITE_DISCORD_CLIENT_ID as string | undefined)?.trim() ||
    runtimeConfig.discordClientId ||
    undefined;

  if (!clientId) {
    return {
      inDiscord: true,
      discordOnlyBlocked: false,
      session: await guestSession(true),
      username: 'لاعب ديسكورد',
      instanceId: params.get('instance_id') || 'DISCORD-ROOM',
    };
  }

  // Loaded only inside Discord: it is a quarter of the app's code
  const { DiscordSDK } = await import('@discord/embedded-app-sdk');
  const discordSdk = new DiscordSDK(clientId);
  await discordSdk.ready();

  const { code } = await discordSdk.commands.authorize({
    client_id: clientId,
    response_type: 'code',
    state: '',
    prompt: 'none',
    scope: ['identify'],
  });

  const tokenRes = await fetch('/.proxy/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Token exchange HTTP ${tokenRes.status}`);
  }
  const { access_token, session } = (await tokenRes.json()) as {
    access_token: string;
    session: string;
  };

  const { user } = await discordSdk.commands.authenticate({ access_token });
  return {
    inDiscord: true,
    discordOnlyBlocked: false,
    session,
    username: user.global_name || user.username,
    avatarUrl: user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
      : undefined,
    instanceId: discordSdk.instanceId,
  };
}
