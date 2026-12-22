import { io, type Socket } from 'socket.io-client';

export async function newSession(baseUrl: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client: 'activity' }), // the only kind that gets the token itself
  });
  return ((await res.json()) as { session: string }).session;
}

/** Connects as `session`, or as a new guest. */
export function createClient(baseUrl: string, session?: string): Socket {
  return io(baseUrl, {
    transports: ['websocket'],
    forceNew: true,
    auth: (cb) => {
      void Promise.resolve(session ?? newSession(baseUrl)).then((s) => cb({ session: s }));
    },
  });
}

export const ask = <T = { ok: boolean; error?: string }>(
  socket: Socket,
  event: string,
  ...payload: unknown[]
): Promise<T> => socket.timeout(4000).emitWithAck(event, ...payload) as Promise<T>;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
