import { randomUUID } from 'node:crypto';
import type { Socket } from 'socket.io';
import type { MatchSettings } from '@kammelhom/engine';
import { userOf } from '../auth/sessions.js';
import type { Listen } from '../net/listen.js';
import {
  nothing,
  parseEmote,
  parseJoin,
  parsePreferences,
  parseProfile,
  parseSeat,
  parseSettings,
  parseText,
} from '../net/parse.js';
import type { RoomManager } from './RoomManager.js';
import { ensureDistinctBotVoices, makeBot } from './seats.js';

/** Account, rooms, seats, chat and reactions: everything outside the card game. */
export function registerLobbyHandlers(on: Listen, socket: Socket, rooms: RoomManager): void {
  const user = userOf(socket);

  on('account:sync', parseProfile, ({ displayName }, ack) => {
    const account = rooms.accountStore.syncAccount({
      userId: user.id,
      displayName: user.name ?? displayName,
      avatarUrl: user.avatarUrl,
    });
    ack({ ok: true, account, activeRoomId: rooms.findActiveRoomForUser(user.id) });
  });

  on('account:update_prefs', parsePreferences, (patch, ack) => {
    const updated = rooms.accountStore.updatePreferences(user.id, patch);
    if (!updated) return ack({ ok: false, error: 'الحساب غير موجود' });

    // Propagate voice preference immediately if currently seated in a room
    const { ctx, seat } = rooms.requireSeated(socket.id);
    if (ctx && seat !== undefined) {
      ctx.state.players[seat].voiceActor = updated.preferences.voiceActor;
      ensureDistinctBotVoices(ctx);
      rooms.broadcastAll(ctx);
    }
    ack({ ok: true, account: updated });
  });

  on('rooms:list', nothing, (_, ack) => {
    const list = rooms.getPublicRooms();
    ack(list);
    socket.emit('rooms:updated', list);
  });

  on('room:join', parseJoin, (req, ack) => rooms.join(socket, req, ack), 'join');

  on('room:leave', nothing, (_, ack) => {
    rooms.leave(socket, true);
    ack({ ok: true });
  });

  on('room:update_settings', parseSettings, (settings) => {
    const { ctx, seat } = rooms.requireSeated(socket.id);
    if (!ctx || seat === undefined || ctx.state.phase !== 'waiting') return;
    const next: MatchSettings = {
      ...ctx.state.settings,
      ...settings,
      enableDeckCut: false,
      // Rule: Sun may only be doubled after the 100-point condition.
      sunDoubleAt100Only: true,
    };
    ctx.state.settings = next;
    rooms.broadcastAll(ctx);
    rooms.broadcastRoomList();
  });

  on('room:switch_seat', parseSeat, (target) => {
    const { ctx, seat } = rooms.requireSeated(socket.id);
    if (!ctx || seat === undefined || seat === target || ctx.state.phase !== 'waiting') return;
    if (!ctx.state.players[target].isBot) return;

    ctx.state.players[target] = { ...ctx.state.players[seat], seat: target };
    ctx.state.players[seat] = makeBot(seat);
    ensureDistinctBotVoices(ctx);
    delete ctx.socketBySeat[seat];
    ctx.socketBySeat[target] = socket.id;
    ctx.seatBySocket.set(socket.id, target);
    rooms.broadcastAll(ctx);
  });

  on(
    'chat:send',
    parseText(140),
    (text, ack) => {
      const ctx = rooms.getRoomForSocket(socket.id);
      if (!ctx) return ack({ ok: false, error: 'لست داخل جلسة حالياً' });
      const seat = ctx.seatBySocket.get(socket.id);
      const spectator = ctx.spectators.get(socket.id);
      if (seat === undefined && !spectator) return ack({ ok: false, error: 'غير مصرح بالإرسال' });

      const senderName =
        seat !== undefined ? ctx.state.players[seat].name : `${spectator!.name} (مشاهد)`;
      ctx.chat = [
        ...ctx.chat.slice(-49),
        { id: randomUUID(), senderName, seat, text, createdAt: Date.now() },
      ];
      ctx.lastActivityAt = Date.now();
      rooms.broadcastMeta(ctx);
      ack({ ok: true });
    },
    'talk'
  );

  on(
    'emote:send',
    parseEmote,
    (text) => {
      const { ctx, seat } = rooms.requireSeated(socket.id);
      if (!ctx || seat === undefined) return;
      ctx.state.callouts = [
        ...ctx.state.callouts.slice(-11),
        { id: randomUUID(), seat, text, kind: 'info', createdAt: Date.now() },
      ];
      rooms.broadcastAll(ctx);
    },
    'talk'
  );
}
