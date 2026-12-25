import { io, type Socket } from 'socket.io-client';
import type { LivePass, StaffOver } from '@kammelhom/engine';
import { serverUrl } from '../discord/sdk';
import { api } from '../online/api';

const WAITS_MS = [1000, 3000, 8000, 15_000];
/** After "too many open pages". */
const FULL_MS = 60_000;

interface Line {
  /** Watch this game. Without it: the numbers and all games. */
  roomId?: string;
  /** What the server sends, by its name. */
  on: Record<string, (what: any) => void>;
  onLive: (live: boolean) => void;
  /** It does not try again after NOT_FOUND and NOT_ALLOWED, and after LIMIT only much later. */
  onOver: (code: StaffOver['code']) => void;
}

/** News straight from a game server. Every connection brings a new pass, because each opens only one. Returns how to stop. */
export function openStaffLine({ roomId, on, onLive, onOver }: Line): () => void {
  let isClosed = false;
  let socket: Socket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;

  const hangUp = () => {
    socket?.off();
    socket?.disconnect();
    socket = undefined;
  };
  /** Only once for each connection: what comes after it is not heard any more. */
  const ended = (code: StaffOver['code'] = 'UNAVAILABLE') => {
    hangUp();
    if (isClosed) return;
    onLive(false);
    if (code !== 'UNAVAILABLE') onOver(code);
    if (code === 'NOT_FOUND' || code === 'NOT_ALLOWED') return void (isClosed = true);
    const wait = WAITS_MS[Math.min(failures++, WAITS_MS.length - 1)];
    timer = setTimeout(connect, code === 'LIMIT' ? FULL_MS : wait * (0.5 + Math.random() / 2));
  };

  async function connect(): Promise<void> {
    // Nobody looks: no pass is spent
    if (document.visibilityState !== 'visible') return void (timer = setTimeout(connect, WAITS_MS[0]));
    const answer = await api<LivePass>('POST', '/admin/live-pass', roomId === undefined ? {} : { roomId });
    if (isClosed) return;
    if (!answer.ok) {
      const { code } = answer;
      return ended(code === 'NOT_FOUND' || code === 'NOT_ALLOWED' || code === 'LIMIT' ? code : 'UNAVAILABLE');
    }
    const mine = (socket = io('/staff', {
      path: serverUrl('/socket.io'),
      transports: ['websocket'],
      auth: { pass: answer.pass },
      reconnection: false, // it would come back with the old pass
      forceNew: true,
      timeout: 6000,
    }));
    for (const [name, take] of Object.entries(on)) {
      mine.on(name, (what: unknown) => {
        failures = 0;
        take(what);
      });
    }
    mine.on('connect', () => onLive(true));
    mine.on('staff:over', ({ code }: StaffOver) => ended(code));
    mine.on('disconnect', () => ended());
    mine.on('connect_error', ({ message }) =>
      ended(message === 'NOT_FOUND' || message === 'NOT_ALLOWED' || message === 'LIMIT' ? message : undefined)
    );
  }
  void connect();

  return () => {
    isClosed = true;
    clearTimeout(timer);
    hangUp();
  };
}
