import { isRunningInsideDiscord } from '../discord/sdk';
import { api, apiUrl, type Answer } from './api';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Leaves for the dev site. Only developers get in: see docs/architecture/one-sign-in.md. */
export async function openDevSite(): Promise<Answer> {
  if (!isRunningInsideDiscord()) {
    window.location.assign(apiUrl('/dev/enter'));
    return { ok: true };
  }
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const answer = await api<{ code: string }>('POST', '/dev/pass', { challenge: base64url(new Uint8Array(hash)) });
  // After "#", so the pass is never sent to a server or written in a log
  if (answer.ok) window.location.assign(`/dev/${window.location.search}#pass=${answer.code}.${verifier}`);
  return answer;
}
