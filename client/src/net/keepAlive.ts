import type { Socket } from 'socket.io-client';

const LOOK_MS = 4000;
/** So long without a word from the server is worth a question. */
const QUIET_MS = 8000;
const ANSWER_MS = 5000;

/**
 * After a change of network or a break in another app, a dead connection can look open for most of a
 * minute. This asks the server, and connects again when no answer comes. Returns how to stop.
 */
export function keepAlive(socket: Socket): () => void {
  let heardAt = Date.now();
  let asking = false;
  const heard = () => (heardAt = Date.now());
  const ask = () => {
    if (asking || !socket.connected || document.hidden) return;
    asking = true;
    const { id } = socket;
    const askedAt = Date.now();
    socket.timeout(ANSWER_MS).emit('alive', (late: Error | null) => {
      asking = false;
      if (!late) heard();
      else if (socket.id === id && heardAt < askedAt) socket.disconnect().connect();
    });
  };
  socket.on('connect', heard);
  // Socket.IO gives up on an attempt without closing it, and the browser then holds back the next one
  socket.on('connect_error', (err) => {
    if (err.message === 'timeout') socket.io.engine.transport.close();
  });
  socket.onAny(heard);
  const look = window.setInterval(() => {
    if (Date.now() - heardAt > QUIET_MS) ask();
  }, LOOK_MS);
  document.addEventListener('visibilitychange', ask);
  window.addEventListener('online', ask);
  return () => {
    window.clearInterval(look);
    document.removeEventListener('visibilitychange', ask);
    window.removeEventListener('online', ask);
  };
}
