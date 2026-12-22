import { useCallback, useEffect, useRef, useState } from 'react';
import type { Me, OnlineFailure } from '@kammelhom/engine';
import { isRunningInsideDiscord } from '../discord/sdk';

/** LIMIT means "too many of these", or `tooFast`: too many requests. */
export type Failure = OnlineFailure & { tooFast?: boolean };
export type Answer<T = object> = (T & { ok: true }) | Failure;

let token: string | null = null;
/** The Discord Activity has no cookie, so it sends its session with every request. */
export const setApiToken = (session: string | null) => void (token = session);

export const apiUrl = (path: string) => `${isRunningInsideDiscord() ? '/.proxy' : ''}/api${path}`;

/** Never throws: no connection or a broken answer counts as UNAVAILABLE. */
export async function api<T = object>(method: string, path: string, body?: unknown): Promise<Answer<T>> {
  try {
    const res = await fetch(apiUrl(path), {
      method,
      credentials: 'include',
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const answer = (await res.json()) as Answer<T>;
    if (answer.ok) return answer;
    if (answer.code) return { ...answer, tooFast: res.status === 429 };
  } catch {
    // answered below
  }
  return { ok: false, code: 'UNAVAILABLE' };
}

/** Loads `path`. The last data stays while loading again. */
export function useApi<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: Failure }>({ path });
  const newest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++newest.current;
    const answer = await api<T>('GET', path);
    if (mine !== newest.current) return;
    setState((s) =>
      answer.ok ? { path, data: answer } : { path, data: s.path === path ? s.data : undefined, error: answer }
    );
  }, [path]);
  useEffect(() => {
    void reload();
    return () => void newest.current++;
  }, [reload]);
  return { ...(state.path === path ? state : { data: undefined, error: undefined }), reload };
}

/** A list that comes in pages. `rowsOf` must not change between renders. */
export function usePages<T extends { next?: string | number | null }, Row>(path: string, rowsOf: (page: T) => Row[]) {
  const [state, setState] = useState<{ path: string; rows?: Row[]; next?: string | number | null; error?: Failure }>({ path });
  const [loading, setLoading] = useState(false);
  const current = useRef(path);
  current.current = path;

  const load = useCallback(
    async (after?: string | number) => {
      setLoading(true);
      const mark = path.includes('?') ? '&' : '?';
      const answer = await api<T>('GET', after === undefined ? path : `${path}${mark}after=${encodeURIComponent(after)}`);
      if (current.current !== path) return;
      setLoading(false);
      setState((s) => {
        const before = after !== undefined && s.path === path ? (s.rows ?? []) : [];
        if (answer.ok) return { path, rows: [...before, ...rowsOf(answer)], next: answer.next };
        return { ...(s.path === path ? s : { path }), error: answer };
      });
    },
    [path, rowsOf]
  );
  useEffect(() => void load(), [load]);

  const shown = state.path === path ? state : { rows: undefined, next: undefined, error: undefined };
  return { ...shown, loading, load };
}

/** Who is signed in. Null until known, and when the server cannot say. */
export function useMe(ready: boolean) {
  const [me, setMe] = useState<Me | null>(null);
  const reload = useCallback(async () => {
    const answer = await api<Me>('GET', '/me');
    if (answer.ok) setMe(answer);
  }, []);
  useEffect(() => {
    if (ready) void reload();
  }, [ready, reload]);
  return { me, reload };
}
