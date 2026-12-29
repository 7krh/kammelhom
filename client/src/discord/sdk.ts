import type { DiscordSDK as Sdk } from '@discord/embedded-app-sdk';
import type { SiteConfig } from '@kammelhom/engine';
import { isHarmless, throughDoors, type Door } from '../online/doors';
import { guestName } from './guestName';
import { tellDiscordLayout } from './pip';

export interface DiscordIdentity {
  inDiscord: boolean;
  /** True in production when opened outside Discord (shows Discord-only gate). */
  discordOnlyBlocked: boolean;
  /** Proves who this player is inside Discord. Empty on the website, where a cookie does. Null when blocked. */
  session: string | null;
  username: string;
  avatarUrl?: string;
  instanceId?: string;
  /** Set on the dev site only. */
  dev?: { realGame?: string };
  /** For the links below the menu. Set on the website only. */
  siteApp?: { discordClientId?: string; sourceUrl?: string };
}

/** Set once Discord answered. Never on dev or after coming back from it. */
let discord: Sdk | null = null;

/** Inside Discord only Discord itself can open another page. False when that is not possible here. */
export async function openOutsideDiscord(url: string): Promise<boolean> {
  if (!discord) return false;
  try {
    // `opened: false`: the player said no to Discord's question
    await discord.commands.openExternalLink({ url });
    return true;
  } catch {
    return false;
  }
}

export function isRunningInsideDiscord(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has('frame_id') && params.has('instance_id');
}

/** Discord's own bar covers the top of the page on phones; index.css moves the game below it. */
export function markDiscordPhone(): void {
  const isPhone = new URLSearchParams(window.location.search).get('platform') === 'mobile';
  document.documentElement.toggleAttribute('data-discord-phone', isPhone && isRunningInsideDiscord());
}

/** The dev game, opened from the real one inside Discord. */
export const isDevInDiscord = () => isRunningInsideDiscord() && window.location.pathname.startsWith('/dev/');

/** Where the server of this game answers. Inside Discord everything goes through its proxy. */
export const serverUrl = (path: string) =>
  isRunningInsideDiscord() ? `/.proxy${isDevInDiscord() ? '/dev' : ''}${path}` : path;

export const apiUrl = (path: string, door: Door = '') => serverUrl(`${door}/api${path}`);

/** A question may hang this long before it is asked again. The answer itself may take longer to arrive. */
const HANGS_MS = 12_000;

async function askDoor(url: string, init: RequestInit, mayAskTwice: boolean): Promise<Response> {
  if (!mayAskTwice) return fetch(url, init);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), HANGS_MS);
  try {
    return await fetch(url, { ...init, signal: stop.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Every request to our API goes through here, see online/doors.ts. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const mayAskTwice = isHarmless(init.method ?? 'GET', path);
  return (await throughDoors(mayAskTwice, (door) => askDoor(apiUrl(path, door), init, mayAskTwice))).res;
}

/** Leaves for a page of the API, such as a sign-in, through a door that answers now. */
export async function openApiPage(path: string): Promise<void> {
  const door = await throughDoors(true, (d) => askDoor(apiUrl('/config', d), {}, true)).then((a) => a.door, (): Door => '');
  window.location.assign(apiUrl(path, door));
}

/** The real game, from the dev game inside Discord. */
export const realGameInDiscord = () => `/${window.location.search}`;

export async function fetchConfig(): Promise<SiteConfig | null> {
  try {
    const res = await apiFetch('/config');
    if (res.ok) return (await res.json()) as SiteConfig;
  } catch {
    // goes on as if nothing was set
  }
  return null;
}

const SESSION_KEY = 'kammelhom_session';
const DOOR_KEY = 'kammelhom_door';

/** The pass the real game gave, `code.verifier`. Taken out of the address before anything else runs. */
const pass = (() => {
  if (!isDevInDiscord() || !window.location.hash.startsWith('#pass=')) return null;
  const found = window.location.hash.slice('#pass='.length);
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return found;
})();

interface DoorAnswer {
  session: string;
  name: string;
  avatarUrl?: string;
}

/** Trades the pass for a session on dev. A pass works once, so a reloaded page goes on with what it got. */
async function enterDev(): Promise<DoorAnswer> {
  if (pass === null) {
    const before = sessionStorage.getItem(DOOR_KEY);
    if (before === null) throw new Error('No pass');
    return JSON.parse(before) as DoorAnswer;
  }
  sessionStorage.removeItem(DOOR_KEY);
  const dot = pass.lastIndexOf('.');
  const res = await apiFetch('/door/pass', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: pass.slice(0, dot), verifier: pass.slice(dot + 1) }),
  });
  if (!res.ok) throw new Error(`Pass HTTP ${res.status}`);
  const { session, name, avatarUrl } = (await res.json()) as DoorAnswer;
  if (!session) throw new Error('Pass without a session');
  sessionStorage.setItem(DOOR_KEY, JSON.stringify({ session, name, avatarUrl }));
  return { session, name, avatarUrl };
}
let entering: Promise<DoorAnswer> | undefined;

/** Who the player is in the real game, kept while its page is open inside Discord. */
const PLAYER_KEY = 'kammelhom_activity_player';
const DISCORD_WAIT_MS = 15_000;
/** Discord's numbers for how it shows the game. */
const LAYOUTS = ['focused', 'pip', 'grid'] as const;

/**
 * Coming back from dev, the page was opened by our own page and not by Discord. Discord's SDK then writes to
 * the wrong address and waits forever, so the game goes on with who it already knew.
 */
function playerBefore(): DiscordIdentity | null {
  const known = sessionStorage.getItem(PLAYER_KEY);
  if (known === null || !document.referrer.startsWith(`${window.location.origin}/`)) return null;
  return JSON.parse(known) as DiscordIdentity;
}

async function askSession(body: object): Promise<{ session?: string } | 'refused' | 'no-pass'> {
  const res = await apiFetch('/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 401) return 'refused';
  if (res.status === 403) return 'no-pass';
  if (!res.ok) throw new Error(`Session HTTP ${res.status}`);
  return (await res.json()) as { session?: string };
}

/**
 * On the website the session is in a cookie that scripts cannot read. Continues it, or starts a guest.
 * False when only Discord players may join.
 */
async function websiteSession(config: Promise<SiteConfig | null>): Promise<boolean> {
  // Before cookies, guests had their session here. The server swaps it for a cookie, once.
  const old = localStorage.getItem(SESSION_KEY);
  const answer = await askSession({ session: old ?? undefined });
  if (answer === 'refused') return false;
  if (answer === 'no-pass') {
    // Dev asks the real site who this is. Only once: after that the player presses "try again".
    const asked = sessionStorage.getItem(DOOR_KEY) !== null;
    sessionStorage.removeItem(DOOR_KEY);
    if (asked || (await config)?.site !== 'dev') throw new Error('Not allowed here');
    sessionStorage.setItem(DOOR_KEY, 'asked');
    void openApiPage('/door/start');
    return new Promise(() => {}); // the page is leaving
  }
  sessionStorage.removeItem(DOOR_KEY);
  if (old !== null) localStorage.removeItem(SESSION_KEY);
  return true;
}

/** For developing inside Discord without a client ID. */
async function activityGuest(): Promise<string> {
  const known = localStorage.getItem(SESSION_KEY) ?? undefined;
  const answer = await askSession({ client: 'activity', session: known });
  if (typeof answer === 'string' || !answer.session) throw new Error('No guests here');
  localStorage.setItem(SESSION_KEY, answer.session);
  return answer.session;
}

/**
 * Signs the player in: with Discord inside a Discord Activity (on dev with the pass), otherwise as a guest.
 * Throws when sign-in fails, so nobody plays without a session.
 */
export async function initDiscordIdentity(): Promise<DiscordIdentity> {
  const inDiscord = isRunningInsideDiscord();
  const params = new URLSearchParams(window.location.search);

  if (!inDiscord) {
    const forcePreviewGate = params.get('preview') === 'discord-gate';
    const asking = fetchConfig();
    const blocked = forcePreviewGate || !(await websiteSession(asking));
    const config = await asking;
    return {
      inDiscord: false,
      discordOnlyBlocked: blocked,
      session: blocked ? null : '',
      username: guestName(),
      dev: config?.site === 'dev' ? { realGame: config.realSite } : undefined,
      siteApp: { discordClientId: config?.discordClientId ?? undefined, sourceUrl: config?.sourceUrl },
    };
  }

  if (isDevInDiscord()) {
    entering ??= enterDev();
    const { session, name, avatarUrl } = await entering;
    return {
      inDiscord: true,
      discordOnlyBlocked: false,
      session,
      username: name,
      avatarUrl,
      instanceId: params.get('instance_id') ?? undefined,
      dev: { realGame: realGameInDiscord() },
    };
  }

  const before = playerBefore();
  if (before) return before;

  const clientId =
    (import.meta.env.VITE_DISCORD_CLIENT_ID as string | undefined)?.trim() ||
    (await fetchConfig())?.discordClientId;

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
  const { DiscordSDK, Events } = await import('@discord/embedded-app-sdk');
  const discordSdk = new DiscordSDK(clientId);
  await Promise.race([
    discordSdk.ready(),
    new Promise((_, fail) => setTimeout(() => fail(new Error('Discord did not answer')), DISCORD_WAIT_MS)),
  ]);
  discord = discordSdk;
  void discordSdk
    .subscribe(Events.ACTIVITY_LAYOUT_MODE_UPDATE, ({ layout_mode }) => tellDiscordLayout(layout_mode < 0 ? null : LAYOUTS[layout_mode as 0 | 1 | 2]))
    .catch(() => {}); // then the size of the window tells

  const { code } = await discordSdk.commands.authorize({
    client_id: clientId,
    response_type: 'code',
    state: '',
    prompt: 'none',
    scope: ['identify'],
  });

  const tokenRes = await apiFetch('/token', {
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
  const player: DiscordIdentity = {
    inDiscord: true,
    discordOnlyBlocked: false,
    session,
    username: user.global_name || user.username,
    avatarUrl: user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
      : undefined,
    instanceId: discordSdk.instanceId,
  };
  sessionStorage.setItem(PLAYER_KEY, JSON.stringify(player));
  return player;
}
