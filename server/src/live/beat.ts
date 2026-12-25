import type { RoomManager } from '../rooms/RoomManager.js';
import { inSeconds, type Db } from '../store/db.js';
import { waitingNow } from './here.js';
import { BEAT_MS, BEATS, type BeatItem, type LiveNow } from './liveSide.js';

/** The last sign of life of a server that crashed stays this long, to say since when nobody can play. */
const KEPT_MS = 86_400_000;

/** Writes signs of life of this server until it is closed. */
export function startBeat(db: Db, rooms: RoomManager): { close(): Promise<void> } {
  const key = { pk: BEATS, sk: rooms.serverId };
  let waiting: LiveNow['waiting'] = { ranked: 0, quick: 0 };
  let writing: Promise<void> | null = null;

  async function write(): Promise<void> {
    try {
      // The server is alive also when the queues do not answer
      waiting = await waitingNow(rooms).catch(() => waiting);
      const at = Date.now();
      const item: BeatItem = { ...key, at, ...rooms.localCounts(), waiting, ttl: inSeconds(at + KEPT_MS) };
      await db.write({ put: item });
    } catch (err) {
      console.error('[beat]', (err as Error).message);
    }
  }
  const beat = () => {
    writing ??= write().finally(() => (writing = null));
  };
  beat();
  const timer = setInterval(beat, BEAT_MS).unref();

  return {
    async close() {
      clearInterval(timer);
      await writing; // or it would come back after it was removed
      await db.write({ remove: key }).catch((err: Error) => console.error('[beat]', err.message));
    },
  };
}
