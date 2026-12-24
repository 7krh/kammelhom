import type { MatchState, RoundState, SeatPlayer, TrickPlay, Seat } from './types.js';

/**
 * A finished match as it was seen, step by step. Every step says only what changed, so the table can show it
 * again without playing it by the rules, which may be different by then.
 */

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/** `s`: the new value. `o`: changed keys, `d`: keys that are gone. `a`: changed places of a list, `n`: its length, `p`: added at its end. */
export type Patch =
  | { s: Json }
  | { o: Record<string, Patch>; d?: string[] }
  | { a?: Record<string, Patch>; n?: number; p?: Json[] };

const isObject = (v: Json | undefined): v is { [key: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Undefined when nothing changed. Both must be plain JSON. */
export function diff(a: Json | undefined, b: Json): Patch | undefined {
  if (a === b) return undefined;
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.min(a.length, b.length);
    const changed: Record<string, Patch> = {};
    for (let i = 0; i < n; i++) {
      const p = diff(a[i], b[i]);
      if (p) changed[i] = p;
    }
    const isSame = Object.keys(changed).length === 0;
    if (isSame && a.length === b.length) return undefined;
    // Most of it moved, such as when a card left the hand
    if (Object.keys(changed).length * 2 > n) return { s: b };
    return {
      ...(!isSame && { a: changed }),
      ...(b.length < a.length && { n: b.length }),
      ...(b.length > a.length && { p: b.slice(n) }),
    };
  }
  if (isObject(a) && isObject(b)) {
    const o: Record<string, Patch> = {};
    for (const [key, value] of Object.entries(b)) {
      const p = diff(a[key], value);
      if (p) o[key] = p;
    }
    const d = Object.keys(a).filter((key) => !(key in b));
    if (Object.keys(o).length + d.length === 0) return undefined;
    return { o, ...(d.length > 0 && { d }) };
  }
  return { s: b };
}

/** Leaves `a` as it was. What did not change stays the same object. */
export function patched(a: Json | undefined, patch: Patch): Json {
  if ('s' in patch) return patch.s;
  if ('o' in patch) {
    const next = { ...(a as { [key: string]: Json }) };
    for (const key of patch.d ?? []) delete next[key];
    for (const [key, p] of Object.entries(patch.o)) next[key] = patched(next[key], p);
    return next;
  }
  const next = (a as Json[]).slice(0, patch.n);
  for (const [i, p] of Object.entries(patch.a ?? {})) next[Number(i)] = patched(next[Number(i)], p);
  return [...next, ...(patch.p ?? [])];
}

/** What the table shows besides the state: the trick that everybody still looks at. */
export interface FilmTrick { plays: TrickPlay[]; winnerSeat: Seat; trickIndex: number; sweeping: boolean; isLastTrick: boolean }
/** A person is only `id`: `p` and their place in the list of people. Their name is looked up when somebody watches. */
export type FilmPlayer = Pick<SeatPlayer, 'seat' | 'id' | 'name' | 'isBot' | 'level' | 'avatarUrl' | 'voiceActor'>;
export interface FilmState extends Pick<MatchState, 'phase' | 'settings' | 'scoreUs' | 'scoreThem' | 'winnerTeam' | 'history' | 'callouts'> {
  round: RoundState | null;
  players: Record<Seat, FilmPlayer>;
  trick: FilmTrick | null;
}
/** `at`: milliseconds since the match began. The first step of a deal holds everything. */
export type FilmStep = [at: number, change: Patch];
/** All steps of one deal. */
export type FilmDeal = FilmStep[];

export function statesOf(deal: FilmDeal): { at: number; state: FilmState }[] {
  let state: Json | undefined;
  return deal.map(([at, change]) => {
    state = patched(state, change);
    return { at, state: state as unknown as FilmState };
  });
}
