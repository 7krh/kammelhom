import { config } from '../config.js';
import { cleanText } from '../net/parse.js';
import type { Identity } from '../store/accounts.js';
import { randomToken, sha256 } from './crypto.js';

/** What the browser keeps, in a cookie scripts cannot read, while the player is at Discord or Google. */
export interface Flow {
  method: 'discord' | 'google';
  /** Comes back with the player, and proves that this browser started the sign-in. */
  state: string;
  /** PKCE: only who started the sign-in can use the code. */
  verifier: string;
  /** Google puts it into the ID token, so an older token cannot be used again. */
  nonce: string;
  /** The account that gets this sign-in method. */
  linkTo?: string;
  /** For the admin page. */
  staff?: true;
}

export const newFlow = (method: Flow['method'], linkTo?: string, staff?: true): Flow => ({
  method,
  state: randomToken(),
  verifier: randomToken(),
  nonce: randomToken(),
  linkTo,
  staff,
});

const redirectUri = (method: Flow['method']) => `${config.publicUrl}/api/auth/${method}/callback`;

export const isAvailable: Record<Flow['method'], boolean> = {
  discord: Boolean(config.publicUrl && config.discordClientId && config.discordClientSecret),
  google: Boolean(!config.discordOnly && config.publicUrl && config.googleClientId && config.googleClientSecret),
};

export function authorizeUrl(flow: Flow): string {
  const isGoogle = flow.method === 'google';
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: isGoogle ? config.googleClientId : config.discordClientId,
    redirect_uri: redirectUri(flow.method),
    scope: isGoogle ? 'openid profile' : 'identify',
    state: flow.state,
    code_challenge: sha256(flow.verifier, 'base64url'),
    code_challenge_method: 'S256',
    // Whoever adds a method, or signs in for the admin page, should see which account it is
    prompt: isGoogle ? 'select_account' : flow.linkTo || flow.staff ? 'consent' : 'none',
  });
  if (isGoogle) params.set('nonce', flow.nonce);
  return `${isGoogle ? 'https://accounts.google.com/o/oauth2/v2/auth' : 'https://discord.com/oauth2/authorize'}?${params}`;
}

/** Swaps the code for the player's identity. */
export async function identityFrom(flow: Flow, code: string): Promise<Identity> {
  const proof = { code, code_verifier: flow.verifier, redirect_uri: redirectUri(flow.method) };
  return flow.method === 'google' ? googleIdentity(proof, flow.nonce) : (await discordIdentity(proof)).identity;
}

async function request<T>(what: string, url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

const askToken = <T>(what: string, url: string, params: Record<string, string>) =>
  request<T>(what, url, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', ...params }) });

interface DiscordUser {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

/** The server asks Discord who the player is, so nobody can claim someone else's account. */
export async function discordIdentity(
  proof: Record<string, string>
): Promise<{ identity: Identity; accessToken: string }> {
  const { access_token: accessToken } = await askToken<{ access_token: string }>(
    'discord token',
    'https://discord.com/api/oauth2/token',
    { client_id: config.discordClientId, client_secret: config.discordClientSecret, ...proof }
  );
  const user = await request<DiscordUser>('discord user', 'https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!user.id) throw new Error('discord user: no id');
  const name = cleanText(user.global_name || user.username, 32);
  const avatarUrl = user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
    : undefined;
  return { identity: { method: 'discord', subject: user.id, label: name, name, avatarUrl }, accessToken };
}

interface GoogleClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  nonce?: string;
  name?: string;
  picture?: string;
}

async function googleIdentity(proof: Record<string, string>, nonce: string): Promise<Identity> {
  const { id_token: idToken } = await askToken<{ id_token: string }>(
    'google token',
    'https://oauth2.googleapis.com/token',
    { client_id: config.googleClientId, client_secret: config.googleClientSecret, ...proof }
  );
  // It came straight from Google over TLS, which proves its origin as well as its signature would
  const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')) as GoogleClaims;
  const isForThisSignIn =
    (claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com') &&
    claims.aud === config.googleClientId &&
    claims.exp * 1000 > Date.now() &&
    claims.nonce === nonce;
  if (!isForThisSignIn || !claims.sub) throw new Error('google: this ID token is not for this sign-in');
  const name = cleanText(claims.name, 32);
  const avatarUrl = claims.picture?.startsWith('https://') ? claims.picture : undefined;
  return { method: 'google', subject: claims.sub, label: name || 'Google', name, avatarUrl };
}
