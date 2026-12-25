import type { LiveSessions } from '../auth/liveSessions.js';
import { timed } from '../net/timed.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import type { LiveSide } from './liveSide.js';

/** People waiting for a match, on all servers. */
export async function waitingNow(rooms: RoomManager): Promise<{ ranked: number; quick: number }> {
  const [ranked, quick] = await Promise.all([rooms.ranked.queueSize(), rooms.quick.size()]);
  return { ranked, quick };
}

/** The live games as seen from a game server: right here. */
export const liveHere = (rooms: RoomManager, sessions: LiveSessions): LiveSide => ({
  ask: (question) => rooms.askServers(question),
  changed: (userId, ended, kept) => sessions.changed(userId, ended, kept),
  siteChanged: () => rooms.reloadSite(),
  async now() {
    const waiting = await timed(() => waitingNow(rooms), 1000);
    return { offline: false, seenAt: Date.now(), ...rooms.counts(), waiting: waiting?.answer ?? { ranked: 0, quick: 0 } };
  },
});
