export interface DiscordIdentity {
  inDiscord: boolean;
  /** True in production when opened outside Discord (shows Discord-only gate). */
  discordOnlyBlocked: boolean;
  /** Proves who this player is inside Discord. Empty on the website, where a cookie does. Null when blocked. */
  session: string | null;
  username: string;
  avatarUrl?: string;
  instanceId?: string;
}

export function isRunningInsideDiscord(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has('frame_id') && params.has('instance_id');
}

async function fetchClientId(): Promise<string | null> {
  try {
    const res = await fetch('/.proxy/api/config');
    if (res.ok) return ((await res.json()) as { discordClientId: string | null }).discordClientId;
  } catch {
    // goes on as if none was set
  }
  return null;
}

const SESSION_KEY = 'kammelhom_session';

async function askSession(url: string, body: object): Promise<{ session?: string } | 'refused'> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 401) return 'refused';
  if (!res.ok) throw new Error(`Session HTTP ${res.status}`);
  return (await res.json()) as { session?: string };
}

/**
 * On the website the session is in a cookie that scripts cannot read. Continues it, or starts a guest.
 * False when only Discord players may join.
 */
async function websiteSession(): Promise<boolean> {
  // Before cookies, guests had their session here. The server swaps it for a cookie, once.
  const old = localStorage.getItem(SESSION_KEY);
  const answer = await askSession('/api/session', { session: old ?? undefined });
  if (answer === 'refused') return false;
  if (old !== null) localStorage.removeItem(SESSION_KEY);
  return true;
}

/** For developing inside Discord without a client ID. */
async function activityGuest(): Promise<string> {
  const known = localStorage.getItem(SESSION_KEY) ?? undefined;
  const answer = await askSession('/.proxy/api/session', { client: 'activity', session: known });
  if (answer === 'refused' || !answer.session) throw new Error('No guests here');
  localStorage.setItem(SESSION_KEY, answer.session);
  return answer.session;
}

/**
 * Signs the player in: with Discord inside a Discord Activity, otherwise as a guest.
 * Throws when sign-in fails, so nobody plays without a session.
 */
export async function initDiscordIdentity(): Promise<DiscordIdentity> {
  const inDiscord = isRunningInsideDiscord();
  const params = new URLSearchParams(window.location.search);

  if (!inDiscord) {
    const forcePreviewGate = params.get('preview') === 'discord-gate';
    const blocked = forcePreviewGate || !(await websiteSession());
    return {
      inDiscord: false,
      discordOnlyBlocked: blocked,
      session: blocked ? null : '',
      username: 'أبو محمد',
    };
  }

  const clientId =
    (import.meta.env.VITE_DISCORD_CLIENT_ID as string | undefined)?.trim() ||
    (await fetchClientId());

  if (!clientId) {
    return {
      inDiscord: true,
      discordOnlyBlocked: false,
      session: await activityGuest(),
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
