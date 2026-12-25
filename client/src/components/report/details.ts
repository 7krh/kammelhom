import type { ProblemReport } from '@kammelhom/engine';

const pick = (names: Array<[string, RegExp]>, from: string) => names.find(([, sign]) => sign.test(from))?.[0];

/** Kind of browser and screen, nothing that points to one device. */
function deviceText(): string {
  const ua = navigator.userAgent;
  const browser = pick([['Edge', /Edg/], ['Firefox', /Firefox|FxiOS/], ['Samsung', /SamsungBrowser/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]], ua);
  const system = pick([['Android', /Android/], ['iOS', /iPhone|iPad/], ['Windows', /Windows/], ['macOS', /Mac/], ['Linux', /Linux/]], ua);
  return [browser, system, `${window.innerWidth}×${window.innerHeight}`].filter(Boolean).join(', ');
}

/** What goes with every message, so nobody has to ask for it. */
export const detailsOf = (screen: string, language: string, error?: string): ProblemReport['details'] => ({
  // A full commit id looks like a token, and the server would take it out
  version: ((import.meta.env.VITE_APP_VERSION as string | undefined) ?? 'dev').slice(0, 7),
  screen,
  language,
  device: deviceText(),
  ...(error && { error }),
});
