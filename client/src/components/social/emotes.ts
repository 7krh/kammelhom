import { EMOTES, FACE_EMOTES, type Emote } from '@kammelhom/engine';
import { useSyncExternalStore } from 'react';

const KEY = 'kammelhom.emotes';
const KEPT = 6;
/** This many in a row, then a short wait. The server's own limit is a little wider. */
const BURST = 3;
const BURST_MS = 4000;
export const REST_MS = 3000;

const watchers = new Set<() => void>();
let sentAt: number[] = [];

function stored(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id) => EMOTES.some((e) => e.id === id)) : [];
  } catch {
    return [];
  }
}

/** `recent`: the newest first. */
let state: { recent: readonly string[]; resting: boolean } = { recent: stored(), resting: false };

function change(patch: Partial<typeof state>): void {
  state = { ...state, ...patch };
  for (const tell of watchers) tell();
}

export const useEmotes = () =>
  useSyncExternalStore(
    (tell) => {
      watchers.add(tell);
      return () => void watchers.delete(tell);
    },
    () => state
  );

/** Sends an emote, unless too many went out just now. */
export function sendEmote(id: string, send: (id: string) => void): void {
  if (state.resting) return;
  send(id);
  const now = Date.now();
  sentAt = [...sentAt.filter((at) => now - at < BURST_MS), now];
  const resting = sentAt.length >= BURST;
  change({ recent: [id, ...state.recent.filter((r) => r !== id)].slice(0, KEPT), resting });
  if (resting) {
    sentAt = [];
    window.setTimeout(() => change({ resting: false }), REST_MS);
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(state.recent));
  } catch {
    // Not remembered then
  }
}

export const recentFirst = (list: readonly Emote[], recent: readonly string[]): Emote[] => {
  const place = (e: Emote) => (recent.includes(e.id) ? recent.indexOf(e.id) : KEPT);
  return [...list].sort((a, b) => place(a) - place(b));
};

export const lastEmote = (recent: readonly string[]): Emote => EMOTES.find((e) => e.id === recent[0]) ?? FACE_EMOTES[0];

export const pictureOf = (emote: Emote): string => `/assets/emotes/${emote.picture}.svg`;

/** The drawings themselves by their address: only a drawing inside the page can move its parts. */
const drawings = new Map<string, string>();
export const drawingOf = (emote: Emote): string | undefined => drawings.get(pictureOf(emote));

let loaded = false;
/** So that the first one appears at once. */
export function loadEmotePictures(): void {
  if (loaded) return;
  loaded = true;
  for (const url of new Set(EMOTES.map(pictureOf))) {
    fetch(url)
      .then(async (answer) => answer.ok && drawings.set(url, await answer.text()))
      .catch(() => {}); // The still picture shows then
  }
}
