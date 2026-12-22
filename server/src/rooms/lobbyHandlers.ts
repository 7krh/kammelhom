import { randomUUID } from 'node:crypto';
import type { MatchSettings } from '@kammelhom/engine';
import { userOf } from '../auth/sessions.js';
import { accountView } from '../store/accounts.js';
import type { Connection } from '../net/connection.js';
import type { Listen } from '../net/listen.js';
import {
  nothing,
  parseAnswer,
  parseEmote,
  parseJoin,
  parsePlayerReport,
  parsePreferences,
  parseProfile,
  parseSeat,
  parseSettings,
  parseText,
} from '../net/parse.js';
import { isPlaying, isRanked } from './contestRules.js';
import type { RoomManager } from './RoomManager.js';
import { ensureDistinctBotVoices, makeBot } from './seats.js';

/** Account, rooms, seats, chat and reactions: everything outside the card game. */
export function registerLobbyHandlers(on: Listen, socket: Connection, rooms: RoomManager): void {
  const user = userOf(socket);

  on('account:sync', parseProfile, async ({ displayName }, ack) => {
    const profile = await rooms.accounts.sync(user.id, displayName);
    if (!profile) return ack({ ok: false, error: 'الحساب غير موجود' });
    ack({ ok: true, account: accountView(profile), activeRoomId: rooms.findActiveRoomForUser(user.id) });
  });

  on('account:update_prefs', parsePreferences, async (patch, ack) => {
    const updated = await rooms.accounts.updatePreferences(user.id, patch);
    if (!updated) return ack({ ok: false, error: 'الحساب غير موجود' });

    // Propagate voice preference immediately if currently seated in a room
    const { ctx, seat } = rooms.requireSeated(socket.id);
    if (ctx && seat !== undefined) {
      ctx.state.players[seat].voiceActor = updated.preferences.voiceActor;
      ensureDistinctBotVoices(ctx);
      rooms.broadcastAll(ctx);
    }
    ack({ ok: true, account: accountView(updated) });
  });

  on('rooms:list', nothing, (_, ack) => {
    ack(rooms.getPublicRooms());
  });

  on('room:join', parseJoin, (req, ack) => void rooms.findAndJoin(socket, req, ack), 'join');

  on('room:leave', nothing, (_, ack) => {
    rooms.leave(socket, true);
    ack({ ok: true });
  });

  on('room:update_settings', parseSettings, (settings) => {
    const { ctx, seat } = rooms.requireSeated(socket.id);
    if (!ctx || seat === undefined || ctx.state.phase !== 'waiting' || ctx.contest) return;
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
      // Partners could tell each other their cards
      if (isRanked(ctx) && isPlaying(ctx)) return ack({ ok: false, error: 'الدردشة تفتح بعد نهاية المباراة' });

      const senderName =
        seat !== undefined ? ctx.state.players[seat].name : `${spectator!.name} (مشاهد)`;
      ctx.chat = [
        ...ctx.chat.slice(-49),
        { id: randomUUID(), senderName, seat, text, createdAt: Date.now() },
      ];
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

  // --- Ranked queue: answered by the server the player is connected to ---

  on('queue:join', nothing, async (_, ack) => ack(await rooms.ranked.joinQueue(user.id)), 'join');

  on('queue:leave', nothing, async (_, ack) => {
    await rooms.ranked.leaveQueue(user.id);
    ack({ ok: true });
  });

  on('queue:answer', parseAnswer, async ({ offerId, accept }, ack) => {
    ack(await rooms.ranked.answerOffer(user.id, offerId, accept));
  });

  on(
    'player:report',
    parsePlayerReport,
    async ({ seat: about, reason }, ack) => {
      const { ctx, seat } = rooms.requireSeated(socket.id);
      if (!ctx || seat === undefined || seat === about) return ack({ ok: false, code: 'NOT_ALLOWED' });
      const player = ctx.state.players[about];
      // The one who left is still the one meant, not the bot in their place
      const reported = ctx.starters[about] ?? (player.isBot ? undefined : player.id);
      if (!reported) return ack({ ok: false, code: 'NOT_FOUND' });
      const table = ctx.contest?.kind === 'ranked' ? ctx.contest.matchId : `${ctx.state.roomId}@${ctx.createdAt}`;
      await rooms.ranked.matches.report(table, user.id, reported, reason);
      ack({ ok: true });
    },
    'talk'
  );
}
