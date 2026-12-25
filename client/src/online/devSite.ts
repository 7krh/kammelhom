import { fetchConfig, isRunningInsideDiscord, openApiPage } from '../discord/sdk';
import { api, type Answer } from './api';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** After signing out. On dev a reload would only sign in again, so it goes to the real site. */
export async function leaveAccount(): Promise<void> {
  window.location.assign((await fetchConfig())?.realSite ?? './');
}

/** Leaves for the dev site. Only developers get in: see docs/architecture/one-sign-in.md. */
export async function openDevSite(): Promise<Answer> {
  if (!isRunningInsideDiscord()) {
    await openApiPage('/dev/enter');
    return { ok: true };
  }
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const answer = await api<{ code: string }>('POST', '/dev/pass', { challenge: base64url(new Uint8Array(hash)) });
  // After "#", so the pass is never sent to a server or written in a log
  if (answer.ok) window.location.assign(`/dev/${window.location.search}#pass=${answer.code}.${verifier}`);
  return answer;
}
