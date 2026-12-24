import { randomUUID } from 'node:crypto';
import type { MatchSettings } from '@kammelhom/engine';
import { isMuted, userOf } from '../auth/sessions.js';
import { withoutBadWords } from '../net/words.js';
import { accountView } from '../store/accounts.js';
import type { Connection } from '../net/connection.js';
import type { Listen } from '../net/listen.js';
import {
  nothing,
  parseEmote,
  parseJoin,
  parsePlayerReport,
  parsePreferences,
  parseProfile,
  parseQuickJoin,
  parseRoomsWanted,
  parseSeat,
  parseSetSeat,
  parseSettings,
  parseText,
} from '../net/parse.js';
import { isPlaying, isRanked } from './contestRules.js';
import type { RoomManager } from './RoomManager.js';
import { ensureDistinctBotVoices, hostSeatOf, makeOpenSeat } from './seats.js';

/** Account, rooms, seats, chat and reactions: everything outside the card game. */
export function registerLobbyHandlers(on: Listen, socket: Connection, rooms: RoomManager): void {
  const user = userOf(socket);

  /** The page asks when it heard nothing for a while: a lost connection can look open for long. */
  on('alive', nothing, (_, ack) => ack({ ok: true }));

  on('account:sync', parseProfile, async ({ displayName }, ack) => {
    const profile = await rooms.accounts.sync(user.id, displayName);
    if (!profile) return ack({ ok: false, error: 'الحساب غير موجود' });
    ack({ ok: true, account: accountView(profile), activeRoomId: rooms.findActiveRoomForUser(user.id) });
  }, 'account');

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
  }, 'account');

  on('rooms:list', parseRoomsWanted, (wanted, ack) => {
    ack(rooms.roomsFor(socket, wanted));
  });

  on('room:join', parseJoin, (req, ack) => void rooms.findAndJoin(socket, req, ack), 'join');

  on('room:leave', nothing, async (_, ack) => {
    rooms.leave(socket, true);
    await rooms.released(user.id);
    ack({ ok: true });
  });

  on('room:update_settings', parseSettings, (settings) => {
    const { ctx, seat } = rooms.requireSeated(socket.id);
    if (!ctx || seat === undefined || ctx.state.phase !== 'waiting' || ctx.contest) return;
    if (seat !== hostSeatOf(ctx)) return;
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
    if (!ctx.state.players[target].open) return;

    ctx.state.players[target] = { ...ctx.state.players[seat], seat: target };
    ctx.state.players[seat] = makeOpenSeat(seat);
    ensureDistinctBotVoices(ctx);
    delete ctx.socketBySeat[seat];
    ctx.socketBySeat[target] = socket.id;
    ctx.seatBySocket.set(socket.id, target);
    rooms.broadcastAll(ctx);
  });

  on('room:set_seat', parseSetSeat, ({ seat: target, to }, ack) => {
    const { ctx, seat } = rooms.requireSeated(socket.id);
    if (!ctx || seat === undefined || seat !== hostSeatOf(ctx)) {
      return ack({ ok: false, error: 'صاحب الجلسة وحده يغيّر المقاعد' });
    }
    if (ctx.state.phase !== 'waiting') return ack({ ok: false, error: 'المقاعد تتغير قبل بداية الصكة فقط' });
    if (seat === target) return ack({ ok: false, error: 'هذا مقعدك أنت' });
    rooms.setSeat(ctx, target, to);
    ack({ ok: true });
  });

  on(
    'chat:send',
    parseText(140),
    (text, ack) => {
      if (isMuted(user)) return ack({ ok: false, error: 'الكتابة موقوفة عنك' });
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
        { id: randomUUID(), senderName, seat, text: withoutBadWords(text), createdAt: Date.now() },
      ];
      rooms.broadcastMeta(ctx);
      ack({ ok: true });
    },
    'talk'
  );

  on(
    'emote:send',
    parseEmote,
    ({ id, text }) => {
      const { ctx, seat } = rooms.requireSeated(socket.id);
      if (!ctx || seat === undefined) return;
      // One emote for each player, so a burst cannot push the game calls out
      const others = ctx.state.callouts.filter((c) => !c.emote || c.seat !== seat);
      ctx.state.callouts = [
        ...others.slice(-11),
        { id: randomUUID(), seat, text, emote: id, kind: 'info', createdAt: Date.now() },
      ];
      rooms.broadcastAll(ctx);
    },
    'talk'
  );

  // --- Ranked queue: answered by the server the player is connected to ---

  on(
    'queue:join',
    nothing,
    async (_, ack) => {
      const joined = await rooms.ranked.joinQueue(user.id);
      if (joined.ok) await rooms.quick.leave(user.id);
      ack(joined);
    },
    'join'
  );

  on('queue:leave', nothing, async (_, ack) => {
    await rooms.ranked.stopWaiting(user.id);
    ack({ ok: true });
  });

  on(
    'quick:join',
    parseQuickJoin,
    async ({ playerName }, ack) =>
      ack(rooms.isPaused('quick') ? { ok: false, code: 'PAUSED' } : await rooms.quick.join(socket, playerName)),
    'join'
  );

  on('quick:leave', nothing, async (_, ack) => {
    await rooms.quick.leave(user.id);
    ack({ ok: true });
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
      const said = ctx.chat.filter((m) => m.seat === about).slice(-10).map((m) => m.text);
      await rooms.ranked.matches.report(table, user.id, reported, reason, said);
      ack({ ok: true });
    },
    'talk'
  );
}
