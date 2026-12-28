import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Socket } from 'socket.io-client';
import type { ClientMatchView } from '@kammelhom/engine';
import { createKammelhomServer, type KammelhomServerInstance } from '../src/app.js';
import { createClient } from './helpers.js';

describe('@kammelhom/server HTTP & Socket.IO integration', () => {
  let server: KammelhomServerInstance;
  let baseUrl: string;

  beforeAll(async () => {
    server = createKammelhomServer();
    await new Promise<void>((resolve) => {
      server.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await server.close();
  });

  /** A hand of only 7/8/9 may call كاشو, which these fixed biddings do not expect: it gets a higher card. */
  const withoutKasho = () => {
    for (const { state } of server.roomManager.rooms.values()) {
      const isLow = ({ rank }: { rank: string }) => ['7', '8', '9'].includes(rank);
      const { hands, deckRemaining } = state.round ?? { hands: {}, deckRemaining: [] };
      for (const hand of Object.values(hands)) {
        const high = deckRemaining.findIndex((c) => !isLow(c));
        if (hand.length === 5 && hand.every(isLow)) [hand[0], deckRemaining[high]] = [deckRemaining[high], hand[0]];
      }
    }
  };

  it('returns healthy status from GET /api/health and public config from GET /api/config', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('kammelhom-server');

    const cfgRes = await fetch(`${baseUrl}/api/config`);
    expect(cfgRes.status).toBe(200);
    const cfgBody = (await cfgRes.json()) as { discordClientId: string | null };
    expect('discordClientId' in cfgBody).toBe(true);
  });

  it('rejects POST /api/token with 400 when authorization code is missing', async () => {
    const res = await fetch(`${baseUrl}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('allows a client to join a solo room, receive sanitized state, and bid into play', async () => {
    const socket: Socket = createClient(baseUrl);

    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });

      const latestStateRef: { view: ClientMatchView | null } = { view: null };
      socket.on('game:state', (view: ClientMatchView) => {
        latestStateRef.view = view;
      });

      const joinAck = await new Promise<{ ok: boolean }>((resolve) => {
        socket.emit(
          'room:join',
          {
            roomId: 'INT-9901',
            playerName: 'اختبار',
            soloBots: true,
            settings: { enableDeckCut: false, ruleMode: 'qayd' },
          },
          (res: { ok: boolean }) => resolve(res)
        );
      });
      expect(joinAck.ok).toBe(true);

      // Wait until bidding or playing state arrives
      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 8000;
        const timer = setInterval(() => {
          const v = latestStateRef.view;
          if (v && v.round && (v.phase === 'bidding_r1' || v.phase === 'playing')) {
            clearInterval(timer);
            resolve();
          } else if (Date.now() > deadline) {
            clearInterval(timer);
            reject(new Error(`Timed out waiting for round start; phase=${v?.phase}`));
          }
        }, 50);
      });

      const view = latestStateRef.view!;
      expect(view.roomId).toBe('INT-9901');
      expect(view.round).not.toBeNull();
      // Sanitization invariant: viewer receives own hand, never raw `hands` map
      expect(view.round!.myHand.length).toBeGreaterThanOrEqual(5);
      expect('hands' in (view.round as unknown as Record<string, unknown>)).toBe(false);
    } finally {
      socket.disconnect();
    }
  });

  it('supports Discord account voice prefs, locked private sessions, chat ack, and room:leave', async () => {
    const host: Socket = createClient(baseUrl);
    const guest: Socket = createClient(baseUrl);

    try {
      await Promise.all([
        new Promise<void>((res, rej) => { host.once('connect', () => res()); host.once('connect_error', rej); }),
        new Promise<void>((res, rej) => { guest.once('connect', () => res()); guest.once('connect_error', rej); }),
      ]);

      // 1. Sync Discord account and save voice actor preference
      const syncRes = await new Promise<{ ok: boolean; account: { preferences: { voiceActor: string } } }>((res) => {
        host.emit('account:sync', { displayName: 'أبو خالد' }, res);
      });
      expect(syncRes.ok).toBe(true);

      const prefRes = await new Promise<{ ok: boolean; account: { preferences: { voiceActor: string } } }>((res) => {
        host.emit('account:update_prefs', { voiceActor: 'voice-4', defaultTurnTimeoutSec: 0 }, res);
      });
      expect(prefRes.ok).toBe(true);
      expect(prefRes.account.preferences.voiceActor).toBe('voice-4');

      // 2. Host creates a locked private room with unlimited timer (0)
      const createRes = await new Promise<{ ok: boolean; roomId: string }>((res) => {
        host.emit(
          'room:join',
          {
            roomId: 'LOCK-77',
            playerName: 'أبو خالد',
            password: '4321',
            settings: { ruleMode: 'qayd', turnTimeoutSec: 0 },
          },
          res
        );
      });
      expect(createRes.ok).toBe(true);

      // 3. Rooms list exposes hasPassword:true and never leaks the password string
      const roomsList = await new Promise<Array<Record<string, unknown>>>((res) => {
        guest.emit('rooms:list', res);
      });
      const lockedRoom = roomsList.find((r) => r.roomId === 'LOCK-77');
      expect(lockedRoom).toBeDefined();
      expect(lockedRoom!.hasPassword).toBe(true);
      expect(lockedRoom!.turnTimeoutSec).toBe(0);
      expect('password' in lockedRoom!).toBe(false);

      // 4. Guest rejected with wrong password, accepted with right password
      const wrongRes = await new Promise<{ ok: boolean; needsPassword?: boolean }>((res) => {
        guest.emit('room:join', { roomId: 'LOCK-77', playerName: 'ضيف', password: '0000' }, res);
      });
      expect(wrongRes.ok).toBe(false);
      expect(wrongRes.needsPassword).toBe(true);

      const okRes = await new Promise<{ ok: boolean }>((res) => {
        guest.emit('room:join', { roomId: 'LOCK-77', playerName: 'ضيف', password: '4321' }, res);
      });
      expect(okRes.ok).toBe(true);

      // 5. Chat message delivers with ack and broadcasts in room:meta
      const metaPromise = new Promise<{ chat: Array<{ text: string }> }>((res) => {
        host.on('room:meta', (m: { chat: Array<{ text: string }> }) => {
          if (m.chat.some((c) => c.text === 'حياكم الله')) res(m);
        });
      });
      const chatAck = await new Promise<{ ok: boolean }>((res) => {
        guest.emit('chat:send', 'حياكم الله', res);
      });
      expect(chatAck.ok).toBe(true);
      const receivedMeta = await metaPromise;
      expect(receivedMeta.chat.some((c) => c.text === 'حياكم الله')).toBe(true);

      // 6. Both leave -> room cleanly disappears from rooms:list
      await new Promise<void>((res) => host.emit('room:leave', () => res()));
      await new Promise<void>((res) => guest.emit('room:leave', () => res()));
      const afterLeave = await new Promise<Array<Record<string, unknown>>>((res) => {
        guest.emit('rooms:list', res);
      });
      expect(afterLeave.find((r) => r.roomId === 'LOCK-77')).toBeUndefined();
    } finally {
      host.disconnect();
      guest.disconnect();
    }
  });

  it('enforces authoritative Qablak, Hokm confirm, Sawa with 8 cards, and zero bidding leak over Socket.IO', async () => {
    const s0: Socket = createClient(baseUrl);
    const s1: Socket = createClient(baseUrl);
    const s2: Socket = createClient(baseUrl);
    const s3: Socket = createClient(baseUrl);
    const all = [s0, s1, s2, s3];

    try {
      await Promise.all(
        all.map(
          (sock) =>
            new Promise<void>((res, rej) => {
              sock.once('connect', () => res());
              sock.once('connect_error', rej);
            })
        )
      );

      const latestBySeat: Partial<Record<number, ClientMatchView>> = {};
      all.forEach((sock, idx) => {
        sock.on('game:state', (v: ClientMatchView) => {
          latestBySeat[idx] = v;
        });
      });

      for (let i = 0; i < 4; i++) {
        const res = await new Promise<{ ok: boolean; seat?: number }>((r) =>
          all[i].emit(
            'room:join',
            {
              roomId: 'BID-FLOW-1',
              playerName: `لاعب ${i}`,
              settings: { ruleMode: 'qayd', turnTimeoutSec: 0, enableDeckCut: false },
            },
            r
          )
        );
        expect(res.ok).toBe(true);
        expect(res.seat).toBe(i);
      }

      s0.emit('game:start');
      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 5000;
        const timer = setInterval(() => {
          if (latestBySeat[1]?.round?.biddingPhase === 'r1_fresh') {
            clearInterval(timer);
            resolve();
          } else if (Date.now() > deadline) {
            clearInterval(timer);
            reject(new Error('Timed out waiting for r1_fresh'));
          }
        }, 30);
      });

      // Only seat 1 (dealer's right) gets allowedBidding actions; seat 0/2/3 get []
      // (a random 7/8/9-only hand may also offer كاشو)
      expect(
        latestBySeat[1]!.round!.allowedBidding.actions.filter((a) => a !== 'kasho')
      ).toEqual(['pass', 'hokm', 'sun']);
      expect(latestBySeat[0]!.round!.allowedBidding.actions).toEqual([]);
      expect(latestBySeat[2]!.round!.allowedBidding.actions).toEqual([]);
      expect(latestBySeat[3]!.round!.allowedBidding.actions).toEqual([]);

      // Seat 1 passes, Seat 2 calls Sun -> Qablak offered to Seat 1
      withoutKasho();
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      expect((await new Promise<{ ok: boolean }>((r) => s2.emit('game:bid', { action: 'sun' }, r))).ok).toBe(true);

      await new Promise<void>((r) => setTimeout(r, 80));
      expect(latestBySeat[1]!.round!.biddingPhase).toBe('qablak');
      expect(latestBySeat[1]!.round!.allowedBidding.actions).toEqual(['qablak', 'pass']);
      expect(latestBySeat[2]!.round!.allowedBidding.actions).toEqual([]);

      // Seat 1 steals with Qablak -> immediately enters playing with 8 cards & Seat 1 as buyer
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'qablak' }, r))).ok).toBe(true);
      await new Promise<void>((r) => setTimeout(r, 80));
      expect(latestBySeat[1]!.phase).toBe('playing');
      expect(latestBySeat[1]!.round!.buyerSeat).toBe(1);
      expect(latestBySeat[1]!.round!.myHand).toHaveLength(8);
      expect(latestBySeat[1]!.round!.allowedBidding.actions).toEqual([]);

      // Seat 1 leads Trick 1 with 8 cards -> free mode lets them call Sawa with all of them
      const sawaRes = await new Promise<{ ok: boolean; pending?: boolean }>((r) =>
        s1.emit('game:sawa', r)
      );
      expect(sawaRes).toMatchObject({ ok: true, pending: true });
    } finally {
      all.forEach((s) => s.disconnect());
    }
  });

  it('enforces server authority on room:update_settings, game:start, game:next_round, game:bid, and game:double', async () => {
    const sockets: Socket[] = Array.from({ length: 5 }, () =>
      createClient(baseUrl)
    );
    const [s0, s1, s2, s3, spectator] = sockets;

    const waitFor = async (predicate: () => boolean, label: string, timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for ${label}`);
    };

    try {
      await Promise.all(
        sockets.map(
          (sock) =>
            new Promise<void>((res, rej) => {
              sock.once('connect', () => res());
              sock.once('connect_error', rej);
            })
        )
      );

      const latestBySeat: Partial<Record<number, ClientMatchView>> = {};
      [s0, s1, s2, s3].forEach((sock, idx) => {
        sock.on('game:state', (v: ClientMatchView) => {
          latestBySeat[idx] = v;
        });
      });

      for (let i = 0; i < 4; i++) {
        const res = await new Promise<{ ok: boolean; seat?: number }>((r) =>
          sockets[i].emit(
            'room:join',
            {
              roomId: 'AUTH-VAL-1',
              playerName: `لاعب ${i}`,
              settings: { ruleMode: 'qayd', turnTimeoutSec: 0, enableDeckCut: true },
            },
            r
          )
        );
        expect(res.ok).toBe(true);
        expect(res.seat).toBe(i);
      }

      const specJoin = await new Promise<{ ok: boolean; spectator?: boolean }>((r) =>
        spectator.emit('room:join', { roomId: 'AUTH-VAL-1', playerName: 'مشاهد', spectate: true }, r)
      );
      expect(specJoin.ok).toBe(true);
      expect(specJoin.spectator).toBe(true);

      await waitFor(() => latestBySeat[0]?.phase === 'waiting', 'waiting state');
      expect(latestBySeat[0]!.settings.enableDeckCut).toBe(false);
      expect(latestBySeat[0]!.settings.sunDoubleAt100Only).toBe(true);

      // Spectator cannot mutate settings or start match
      spectator.emit('room:update_settings', { ruleMode: 'guided', targetScore: 300 });
      spectator.emit('game:start');
      await new Promise((r) => setTimeout(r, 80));
      expect(latestBySeat[0]!.phase).toBe('waiting');
      expect(latestBySeat[0]!.settings.ruleMode).toBe('qayd');
      expect(latestBySeat[0]!.settings.targetScore).toBe(152);

      // Seated player updates settings: whitelisted fields apply, targetScore clamps, deckCut/sunDouble100 forced
      s0.emit('room:update_settings', {
        ruleMode: 'guided',
        turnTimeoutSec: 15,
        targetScore: 5000,
        enableDeckCut: true,
        sunDoubleAt100Only: false,
      });
      await waitFor(
        () =>
          latestBySeat[0]?.settings.ruleMode === 'guided' &&
          latestBySeat[0]?.settings.turnTimeoutSec === 15,
        'updated settings'
      );
      expect(latestBySeat[0]!.settings.targetScore).toBe(1000);
      expect(latestBySeat[0]!.settings.enableDeckCut).toBe(false);
      expect(latestBySeat[0]!.settings.sunDoubleAt100Only).toBe(true);

      // Invalid turnTimeoutSec value is ignored while valid fields update
      s0.emit('room:update_settings', {
        ruleMode: 'qayd',
        turnTimeoutSec: 999 as unknown as 0,
        targetScore: 152,
      });
      await waitFor(() => latestBySeat[0]?.settings.ruleMode === 'qayd', 'restored ruleMode');
      expect(latestBySeat[0]!.settings.turnTimeoutSec).toBe(15);
      expect(latestBySeat[0]!.settings.targetScore).toBe(152);

      // Restore unlimited timer before starting match
      s0.emit('room:update_settings', { turnTimeoutSec: 0 });
      await waitFor(() => latestBySeat[0]?.settings.turnTimeoutSec === 0, 'unlimited timer');

      // Start match -> bidding_r1
      s0.emit('game:start');
      await waitFor(() => latestBySeat[1]?.round?.biddingPhase === 'r1_fresh', 'r1_fresh');
      const roundNumberBefore = latestBySeat[1]!.round!.roundNumber;
      const floorBefore = latestBySeat[1]!.round!.floorCard!.id;

      // room:update_settings, game:start, and game:next_round are ignored mid-round
      s0.emit('room:update_settings', { ruleMode: 'guided', targetScore: 50 });
      s0.emit('game:start');
      s0.emit('game:next_round');
      await new Promise((r) => setTimeout(r, 80));
      expect(latestBySeat[1]!.phase).toBe('bidding_r1');
      expect(latestBySeat[1]!.settings.ruleMode).toBe('qayd');
      expect(latestBySeat[1]!.settings.targetScore).toBe(152);
      expect(latestBySeat[1]!.round!.roundNumber).toBe(roundNumberBefore);
      expect(latestBySeat[1]!.round!.floorCard!.id).toBe(floorBefore);

      // Out-of-turn seat and malformed/illegal game:bid payloads are rejected
      expect((await new Promise<{ ok: boolean }>((r) => s0.emit('game:bid', { action: 'pass' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', null, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', {}, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'wala' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'ashkal' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'double' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'name_suit', suit: 'hearts' }, r))).ok).toBe(false);

      // game:double rejected during fresh R1 (must not silently pass)
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:double', null, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:double', { action: 'pass' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:double', { action: 'bogus' }, r))).ok).toBe(false);
      expect(latestBySeat[1]!.round!.turnSeat).toBe(1);
      expect(latestBySeat[1]!.round!.biddingPhase).toBe('r1_fresh');

      // Spectator bid is ignored
      spectator.emit('game:bid', { action: 'pass' });
      await new Promise((r) => setTimeout(r, 60));
      expect(latestBySeat[1]!.round!.turnSeat).toBe(1);

      withoutKasho();
      // Flow: Seat 1 pass -> Seat 2 hokm -> Seat 3 pass (wala rejected) -> Seat 0 (partner, dealer) cannot double, calls Ashkal -> Qablak for Seat 3 with Ashkal
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      expect((await new Promise<{ ok: boolean }>((r) => s2.emit('game:bid', { action: 'hokm' }, r))).ok).toBe(true);
      await waitFor(() => latestBySeat[3]?.round?.biddingPhase === 'hokm_ask', 'hokm_ask seat 3');
      const onAce = latestBySeat[3]!.round!.floorCard!.rank === 'A'; // then nobody may call Ashkal
      expect(latestBySeat[3]!.round!.allowedBidding.actions).toEqual(['pass', 'sun', ...(onAce ? [] : ['ashkal']), 'double']);
      expect((await new Promise<{ ok: boolean }>((r) => s3.emit('game:bid', { action: 'wala' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s3.emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);

      await waitFor(() => latestBySeat[0]?.round?.turnSeat === 0 && latestBySeat[0]?.round?.biddingPhase === 'hokm_ask', 'hokm_ask seat 0');
      // Partner cannot Double in HOKM_ASK, but dealer CAN call Ashkal
      expect(latestBySeat[0]!.round!.allowedBidding.actions).toEqual(['pass', 'sun', ...(onAce ? [] : ['ashkal'])]);
      expect((await new Promise<{ ok: boolean }>((r) => s0.emit('game:bid', { action: 'double' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s0.emit('game:bid', { action: onAce ? 'sun' : 'ashkal' }, r))).ok).toBe(true);

      // Qablak asks Seat 1 first (top priority), then Seat 3 (dealer-left, also Ashkal); no Wala
      await waitFor(() => latestBySeat[1]?.round?.biddingPhase === 'qablak', 'qablak seat 1');
      expect(latestBySeat[1]!.round!.allowedBidding.actions).toEqual(['qablak', 'pass']);
      expect((await new Promise<{ ok: boolean }>((r) => s1.emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      await waitFor(() => latestBySeat[3]?.round?.biddingPhase === 'qablak' && latestBySeat[3]?.round?.turnSeat === 3, 'qablak seat 3');
      expect(latestBySeat[3]!.round!.allowedBidding.actions).toEqual(['qablak', 'pass', ...(onAce ? [] : ['ashkal'])]);
      expect((await new Promise<{ ok: boolean }>((r) => s3.emit('game:bid', { action: 'wala' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => s3.emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);

      await waitFor(() => latestBySeat[0]?.phase === 'playing', 'playing after ashkal');
      expect(latestBySeat[0]!.round!.mode).toBe('sun');
      expect(latestBySeat[0]!.round!.ashkalUsed).toBe(!onAce);
      expect(latestBySeat[0]!.round!.buyerSeat).toBe(0);
      expect(latestBySeat[0]!.round!.myHand).toHaveLength(8);
    } finally {
      sockets.forEach((s) => s.disconnect());
    }
  });

  it('enforces R2 Wala vs HOKM_ASK Pass, Hokm2 Double interleaved 3 suits+Triple settlement, and buyer ToSun without Qablak', async () => {
    const waitFor = async (predicate: () => boolean, label: string, timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for ${label}`);
    };

    // --- Scenario 1: R2 Wala -> Hokm2 -> Double (closed) -> [3 suits + triple] (no Pass) -> name_suit settles x2 closed ---
    const roomA = Array.from({ length: 4 }, () =>
      createClient(baseUrl)
    );
    try {
      await Promise.all(
        roomA.map(
          (sock) =>
            new Promise<void>((res, rej) => {
              sock.once('connect', () => res());
              sock.once('connect_error', rej);
            })
        )
      );
      const viewsA: Partial<Record<number, ClientMatchView>> = {};
      roomA.forEach((sock, idx) => sock.on('game:state', (v: ClientMatchView) => { viewsA[idx] = v; }));

      for (let i = 0; i < 4; i++) {
        const res = await new Promise<{ ok: boolean }>((r) =>
          roomA[i].emit('room:join', {
            roomId: 'BID-HOKM2-1',
            playerName: `لاعب ${i}`,
            settings: { ruleMode: 'qayd', turnTimeoutSec: 0 },
          }, r)
        );
        expect(res.ok).toBe(true);
      }

      roomA[0].emit('game:start');
      await waitFor(() => viewsA[1]?.round?.biddingPhase === 'r1_fresh', 'roomA r1_fresh');

      // All 4 pass R1 -> R2 fresh
      for (const seat of [1, 2, 3, 0]) {
        expect((await new Promise<{ ok: boolean }>((r) => roomA[seat].emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      }
      await waitFor(() => viewsA[1]?.round?.biddingPhase === 'r2_fresh', 'roomA r2_fresh');
      expect(viewsA[1]!.round!.allowedBidding.actions).toEqual(['wala', 'hokm2', 'sun']);
      expect((await new Promise<{ ok: boolean }>((r) => roomA[1].emit('game:bid', { action: 'pass' }, r))).ok).toBe(false);

      // Seat 1 wala, Seat 2 hokm2
      expect((await new Promise<{ ok: boolean }>((r) => roomA[1].emit('game:bid', { action: 'wala' }, r))).ok).toBe(true);
      expect((await new Promise<{ ok: boolean }>((r) => roomA[2].emit('game:bid', { action: 'hokm2' }, r))).ok).toBe(true);
      await waitFor(() => viewsA[3]?.round?.biddingPhase === 'hokm_ask', 'roomA r2 hokm_ask');

      // In R2 HOKM_ASK, decline is Pass (not Wala)
      expect(viewsA[3]!.round!.allowedBidding.actions.filter((a) => a !== 'ashkal')).toEqual(['pass', 'sun', 'double']);
      expect((await new Promise<{ ok: boolean }>((r) => roomA[3].emit('game:bid', { action: 'wala' }, r))).ok).toBe(false);

      // Seat 3 rejects malformed game:double, then doubles closed
      expect((await new Promise<{ ok: boolean }>((r) => roomA[3].emit('game:double', { action: 'bogus' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => roomA[3].emit('game:double', { action: 'double', openMode: 'invalid' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => roomA[3].emit('game:double', { action: 'double', openMode: 'closed' }, r))).ok).toBe(true);

      // Buyer (Seat 2) sees interleaved [3 non-floor suits + triple], no pass
      await waitFor(() => viewsA[2]?.round?.biddingPhase === 'triple', 'roomA hokm2 triple');
      const floorSuit = viewsA[2]!.round!.floorCard!.suit;
      const allowed = viewsA[2]!.round!.allowedBidding;
      expect(allowed.actions).toEqual(['name_suit', 'triple']);
      expect(allowed.suits).toHaveLength(3);
      expect(allowed.suits).not.toContain(floorSuit);

      // Reject pass, floor suit, and invalid suit
      expect((await new Promise<{ ok: boolean }>((r) => roomA[2].emit('game:bid', { action: 'pass' }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => roomA[2].emit('game:bid', { action: 'name_suit', suit: floorSuit }, r))).ok).toBe(false);
      expect((await new Promise<{ ok: boolean }>((r) => roomA[2].emit('game:bid', { action: 'name_suit', suit: 'joker' }, r))).ok).toBe(false);

      // Naming an allowed suit immediately settles Hokm at x2 closed
      const chosenSuit = allowed.suits[0];
      expect((await new Promise<{ ok: boolean }>((r) => roomA[2].emit('game:bid', { action: 'name_suit', suit: chosenSuit }, r))).ok).toBe(true);
      await waitFor(() => viewsA[2]?.phase === 'playing', 'roomA playing x2');
      expect(viewsA[2]!.round!.mode).toBe('hokm');
      expect(viewsA[2]!.round!.trumpSuit).toBe(chosenSuit);
      expect(viewsA[2]!.round!.doubleLevel).toBe(2);
      expect(viewsA[2]!.round!.hokmOpenMode).toBe('closed');
      expect(viewsA[2]!.round!.myHand).toHaveLength(8);
    } finally {
      roomA.forEach((s) => s.disconnect());
    }

    // --- Scenario 2: Hokm confirm -> buyer ToSun skips Qablak completely ---
    const roomB = Array.from({ length: 4 }, () =>
      createClient(baseUrl)
    );
    try {
      await Promise.all(
        roomB.map(
          (sock) =>
            new Promise<void>((res, rej) => {
              sock.once('connect', () => res());
              sock.once('connect_error', rej);
            })
        )
      );
      const viewsB: Partial<Record<number, ClientMatchView>> = {};
      roomB.forEach((sock, idx) => sock.on('game:state', (v: ClientMatchView) => { viewsB[idx] = v; }));

      for (let i = 0; i < 4; i++) {
        const res = await new Promise<{ ok: boolean }>((r) =>
          roomB[i].emit('room:join', {
            roomId: 'BID-TOSUN-1',
            playerName: `لاعب ${i}`,
            settings: { ruleMode: 'qayd', turnTimeoutSec: 0 },
          }, r)
        );
        expect(res.ok).toBe(true);
      }

      roomB[0].emit('game:start');
      await waitFor(() => viewsB[1]?.round?.biddingPhase === 'r1_fresh', 'roomB r1_fresh');
      withoutKasho();

      // Seat 1 pass, Seat 2 hokm, Seats 3, 0, 1 pass -> Seat 2 hokm_confirm
      expect((await new Promise<{ ok: boolean }>((r) => roomB[1].emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      expect((await new Promise<{ ok: boolean }>((r) => roomB[2].emit('game:bid', { action: 'hokm' }, r))).ok).toBe(true);
      for (const seat of [3, 0, 1]) {
        expect((await new Promise<{ ok: boolean }>((r) => roomB[seat].emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      }
      await waitFor(() => viewsB[2]?.round?.biddingPhase === 'hokm_confirm', 'roomB hokm_confirm');
      expect(viewsB[2]!.round!.allowedBidding.actions).toEqual(['confirm_hokm', 'to_sun']);
      expect((await new Promise<{ ok: boolean }>((r) => roomB[2].emit('game:bid', { action: 'pass' }, r))).ok).toBe(false);

      // Buyer ToSun skips Qablak and enters playing directly with Sun
      expect((await new Promise<{ ok: boolean }>((r) => roomB[2].emit('game:bid', { action: 'to_sun' }, r))).ok).toBe(true);
      await waitFor(() => viewsB[2]?.phase === 'playing', 'roomB playing sun');
      expect(viewsB[2]!.round!.mode).toBe('sun');
      expect(viewsB[2]!.round!.buyerSeat).toBe(2);
      expect(viewsB[2]!.round!.qablakPending).toBeNull();
      expect(viewsB[2]!.round!.myHand).toHaveLength(8);
    } finally {
      roomB.forEach((s) => s.disconnect());
    }

    // --- Scenario 3: Partner overrides friend's Hokm with Sun over Socket.IO ---
    const roomC = Array.from({ length: 4 }, () =>
      createClient(baseUrl)
    );
    try {
      await Promise.all(
        roomC.map(
          (sock) =>
            new Promise<void>((res, rej) => {
              sock.once('connect', () => res());
              sock.once('connect_error', rej);
            })
        )
      );
      const viewsC: Partial<Record<number, ClientMatchView>> = {};
      roomC.forEach((sock, idx) => sock.on('game:state', (v: ClientMatchView) => { viewsC[idx] = v; }));

      for (let i = 0; i < 4; i++) {
        const res = await new Promise<{ ok: boolean }>((r) =>
          roomC[i].emit('room:join', {
            roomId: 'BID-PARTNER-SUN-1',
            playerName: `لاعب ${i}`,
            settings: { ruleMode: 'qayd', turnTimeoutSec: 0 },
          }, r)
        );
        expect(res.ok).toBe(true);
      }

      roomC[0].emit('game:start');
      await waitFor(() => viewsC[1]?.round?.biddingPhase === 'r1_fresh', 'roomC r1_fresh');

      // Seat 1 passes, Seat 2 (Seat 0's partner) bids Hokm, Seat 3 passes
      withoutKasho();
      expect((await new Promise<{ ok: boolean }>((r) => roomC[1].emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      expect((await new Promise<{ ok: boolean }>((r) => roomC[2].emit('game:bid', { action: 'hokm' }, r))).ok).toBe(true);
      expect((await new Promise<{ ok: boolean }>((r) => roomC[3].emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      await waitFor(() => viewsC[0]?.round?.turnSeat === 0 && viewsC[0]?.round?.biddingPhase === 'hokm_ask', 'roomC partner hokm_ask');

      // Seat 0 (partner of Seat 2, dealer) sees pass + sun, and Ashkal unless on an Ace (no double) and overrides with Sun
      expect(viewsC[0]!.round!.allowedBidding.actions.filter((a) => a !== 'ashkal')).toEqual(['pass', 'sun']);
      expect((await new Promise<{ ok: boolean }>((r) => roomC[0].emit('game:bid', { action: 'sun' }, r))).ok).toBe(true);
      await waitFor(() => viewsC[3]?.round?.biddingPhase === 'qablak', 'roomC qablak');
      expect((await new Promise<{ ok: boolean }>((r) => roomC[1].emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);
      expect((await new Promise<{ ok: boolean }>((r) => roomC[3].emit('game:bid', { action: 'pass' }, r))).ok).toBe(true);

      await waitFor(() => viewsC[0]?.phase === 'playing', 'roomC playing sun');
      expect(viewsC[0]!.round!.mode).toBe('sun');
      expect(viewsC[0]!.round!.buyerSeat).toBe(0);
      expect(viewsC[0]!.round!.ashkalUsed).toBe(false);
    } finally {
      roomC.forEach((s) => s.disconnect());
    }
  });
});
