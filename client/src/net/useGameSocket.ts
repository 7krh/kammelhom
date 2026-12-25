import { keepAlive } from './keepAlive';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  BidActionType,
  BiddingPhase,
  Callout,
  ClientMatchView,
  Contest,
  DoubleActionType,
  HokmOpenMode,
  MatchSettings,
  OnlineFailure,
  Phase,
  PlayerReportReason,
  ProjectType,
  QaydClaim,
  QueueStatus,
  QuickStatus,
  RankedResult,
  Seat,
  SiteNotice,
  Suit,
  TablePreferences,
  TrickPlay,
  teamOf,
} from '@kammelhom/engine';
import { serverUrl } from '../discord/sdk';
import { createGameAudio } from '../audio/gameAudio';
import { soundEngine } from '../audio/sounds';
import type { VoiceActorId } from '../audio/voiceActors';
import { applySettings } from '../settings';
import { isHidden } from '../components/social/hidden';
import { shouldPing } from './chat';
import { isLiveResting, watchLive } from './resting';

export interface ChatMessage {
  id: string;
  senderName: string;
  seat?: Seat;
  text: string;
  isSystem?: boolean;
  createdAt: number;
}

export interface SpectatorInfo {
  id: string;
  name: string;
  avatarUrl?: string;
}

export interface PublicRoomSummary {
  roomId: string;
  hostName: string;
  hostAvatarUrl?: string;
  playerCount: number;
  openSeats: number;
  maxPlayers: 4;
  spectatorCount: number;
  phase: Phase;
  ruleMode: 'qayd' | 'guided';
  turnTimeoutSec: number;
  targetScore: number;
  isPrivate: boolean;
  hasPassword: boolean;
  discordInstanceId?: string;
  createdAt: number;
  contest?: Contest;
}

export interface UserPreferences extends Partial<TablePreferences> {
  voiceActor: VoiceActorId;
  sfxEnabled: boolean;
  voiceEnabled: boolean;
  defaultRuleMode: 'qayd' | 'guided';
  defaultTurnTimeoutSec: 0 | 10 | 15 | 30;
  biddingPredetermination?: boolean;
  sawaConfirmation?: boolean;
}

export interface UserAccount {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  stats: {
    played: number;
    wins: number;
    losses: number;
  };
  preferences: UserPreferences;
  createdAt: number;
  lastSeenAt: number;
}

export interface RoomMeta {
  turnDeadlineAt: number | null;
  turnTotalSec: number;
  afkUntilBySeat: Partial<Record<Seat, number>>;
  autoPlaySeats: Seat[];
  trickReveal: {
    plays: TrickPlay[];
    winnerSeat: Seat;
    trickIndex: number;
    sweeping: boolean;
    isLastTrick: boolean;
    tapDeadlineAt: number;
    tappedSeats: Seat[];
  } | null;
  chat: ChatMessage[];
  spectators: SpectatorInfo[];
  spectatorCount: number;
  isPrivate: boolean;
  hasPassword: boolean;
  isSpectator?: boolean;
  contest?: Contest;
  /** Who may start, and change the seats and the settings. */
  hostSeat: Seat | null;
  /** Made by quick play: the match starts by itself. */
  quick: boolean;
  /** Proof of a fair deal: the seed's SHA-256 from the start, the seed once the match is over. */
  fairness?: { commitment: string; seed: string | null };
}

export interface JoinParams {
  roomId?: string;
  playerName: string;
  voiceActor?: VoiceActorId;
  soloBots?: boolean;
  isPrivate?: boolean;
  password?: string;
  discordInstanceId?: string;
  spectate?: boolean;
  /** Only take back the seat held before the connection dropped. */
  rejoin?: boolean;
  settings?: Partial<MatchSettings>;
  /** Opens the table in this season. */
  leagueId?: string;
}

export interface JoinAnswer {
  ok: boolean;
  roomId?: string;
  seat?: Seat;
  spectator?: boolean;
  needsPassword?: boolean;
  error?: string;
}

/** A state waits at most this long for the `room:meta` that belongs to it. */
const META_WAIT_MS = 400;

const QUEUE_ENDED = {
  removed: 'طلعت من البحث',
  closed: 'أقفل اللعب التنافسي',
  paused: 'وقّفنا هذا اللعب شوي. تقدر تلعب ضد الكمبيوتر.',
};

export const EMPTY_META: RoomMeta = {
  turnDeadlineAt: null,
  turnTotalSec: 15,
  afkUntilBySeat: {},
  autoPlaySeats: [],
  trickReveal: null,
  chat: [],
  spectators: [],
  spectatorCount: 0,
  isPrivate: false,
  hasPassword: false,
  isSpectator: false,
  hostSeat: null,
  quick: false,
};

/** Connects once the player has a session (`null` while signing in, empty when a cookie has it). */
export function useGameSocket(session: string | null, discordInstanceId?: string) {
  const socketRef = useRef<Socket | null>(null);
  /** The list of tables is cut short, except for these. */
  const wantedRef = useRef<{ discordInstanceId?: string; leagueId?: string }>({});
  wantedRef.current.discordInstanceId = discordInstanceId;
  const [connected, setConnected] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [match, setMatch] = useState<ClientMatchView | null>(null);
  const [meta, setMeta] = useState<RoomMeta>(EMPTY_META);
  const [toast, setToast] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueStatus | null>(null);
  const [quick, setQuick] = useState<QuickStatus | null>(null);
  const [notice, setNotice] = useState<SiteNotice | null>(null);
  /** Goes up when staff wrote to this player: their account has it. */
  const [told, setTold] = useState(0);
  /** When the search began, by this device's clock if it began here: it may differ from the server's. */
  const quickSinceRef = useRef<number | null>(null);
  const [rankedResult, setRankedResult] = useState<RankedResult | null>(null);

  const audioRef = useRef(createGameAudio());
  /** Newest chat message seen. Undefined until the first list after joining. */
  const lastChatIdRef = useRef<string | null | undefined>(undefined);
  const mySeatRef = useRef<Seat>(0);
  /** The newest state, until the `room:meta` sent right after it arrives. */
  const heldRef = useRef<{ view: ClientMatchView; timer: number } | null>(null);

  const dropHeld = () => {
    if (heldRef.current) window.clearTimeout(heldRef.current.timer);
    heldRef.current = null;
  };
  const showHeld = () => {
    const view = heldRef.current?.view;
    dropHeld();
    if (!view) return;
    setMatch(view);
    setActiveRoomId(view.phase === 'match_over' ? null : view.roomId);
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  // Unlock Web Audio after first user interaction
  useEffect(() => {
    const unlock = () => soundEngine.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const refreshRooms = useCallback(() => {
    socketRef.current?.emit('rooms:list', wantedRef.current, (list: PublicRoomSummary[]) => {
      if (Array.isArray(list)) setRooms(list);
    });
  }, []);

  useEffect(() => {
    if (session === null) return;
    const socket = io({
      path: serverUrl('/socket.io'),
      transports: ['websocket'], // with several servers, polling would need sticky sessions
      auth: session ? { session } : {},
      timeout: 6000, // an attempt that began while the network was gone never gets an answer
    });
    socketRef.current = socket;
    const stopAsking = keepAlive(socket);
    const live = watchLive();
    live.lost(); // until the first connection

    socket.on('connect', () => {
      setConnected(true);
      live.back();
      // The server tells a new connection what still holds
      setQueue(null);
      setQuick(null);
      refreshRooms();
    });
    socket.on('disconnect', (reason) => {
      setConnected(false);
      live.lost();
      // Socket.IO reconnects by itself, except when the server closed the connection
      if (reason === 'io server disconnect') window.setTimeout(() => socket.connect(), 5000);
    });
    // Signed out here or on another device
    socket.on('session:ended', () => setSessionExpired(true));
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthorized') setSessionExpired(true);
      // Socket.IO does not try again by itself after the server said no
      else if (!socket.active) window.setTimeout(() => socket.connect(), 5000);
    });

    socket.on('rooms:updated', (list: PublicRoomSummary[]) => {
      setRooms(Array.isArray(list) ? list : []);
    });

    socket.on('game:state', (view: ClientMatchView) => {
      audioRef.current.onState(view);
      mySeatRef.current = view.viewerSeat;
      // A finished trick has left the state and is only in the meta: shown apart, its cards would
      // vanish for a moment and then fly in again.
      dropHeld();
      heldRef.current = { view, timer: window.setTimeout(showHeld, META_WAIT_MS) };
    });

    socket.on('site:notice', setNotice);
    socket.on('staff:told', () => setTold((n) => n + 1));
    socket.on('queue:status', setQueue);
    socket.on('queue:ended', ({ reason }: { reason: keyof typeof QUEUE_ENDED }) => showToast(QUEUE_ENDED[reason]));
    socket.on('ranked:start', ({ roomId }: { roomId: string }) => {
      soundEngine.playMatchFound();
      setRankedResult(null);
      void joinRoom({ roomId, playerName: '' });
    });
    socket.on('ranked:result', setRankedResult);

    socket.on('quick:status', (status: QuickStatus | null) => {
      if (status) quickSinceRef.current ??= status.waitingSince;
      else quickSinceRef.current = null;
      setQuick(status && { ...status, waitingSince: quickSinceRef.current! });
    });
    // The server has seated this player already
    socket.on('quick:start', () => {
      soundEngine.playMatchFound();
      quickSinceRef.current = null;
      setQuick(null);
    });

    // Taken out of the table, with the reason. Without one, the same account opened it in another tab
    socket.on('room:replaced', (why?: { error: string }) => {
      soundEngine.cancelAll();
      dropHeld();
      setMatch(null);
      setMeta(EMPTY_META);
      if (why) setActiveRoomId(null);
      refreshRooms(); // not sent during a game
      showToast(why?.error ?? 'فتحت اللعبة في نافذة ثانية');
    });

    socket.on('room:meta', (incomingMeta: RoomMeta) => {
      const newest = incomingMeta.chat.at(-1);
      const mySeat = incomingMeta.isSpectator ? undefined : mySeatRef.current;
      if (newest && isHidden(newest.seat, newest.senderName)) {
        // Silent too
      } else if (shouldPing(newest, lastChatIdRef.current, mySeat)) soundEngine.playChatPing();
      else if (mySeat !== undefined && shouldPing(newest, lastChatIdRef.current, undefined)) soundEngine.playMessagePop();
      lastChatIdRef.current = newest?.id ?? null;
      audioRef.current.onMeta(incomingMeta);
      showHeld();
      setMeta(incomingMeta);
    });

    return () => {
      stopAsking();
      live.back();
      soundEngine.cancelAll();
      dropHeld();
      socket.disconnect();
    };
  }, [session, showToast]);

  const emitWithAck = useCallback(
    <T = { ok: boolean; error?: string }>(event: string, payload?: unknown, quiet = false): Promise<T> => {
      return new Promise((resolve) => {
        const sock = socketRef.current;
        if (!sock) {
          resolve({ ok: false, error: 'غير متصل بالسيرفر' } as T);
          return;
        }
        // Socket.IO would send it whenever the server is back, when nobody expects it any more
        if (isLiveResting() && !event.startsWith('account:')) {
          resolve({ ok: false, error: 'اللعب المباشر متوقف شوي ويرجع قريب' } as T);
          return;
        }
        const cb = (res: T & { ok?: boolean; error?: string }) => {
          if (res && res.ok === false && res.error && !quiet) {
            showToast(res.error);
          }
          resolve(res);
        };
        if (payload !== undefined) {
          sock.emit(event, payload, cb);
        } else {
          sock.emit(event, cb);
        }
      });
    },
    [showToast]
  );

  const syncAccount = useCallback(
    async (params: { displayName: string }) => {
      const res = await emitWithAck<{
        ok: boolean;
        account?: UserAccount;
        activeRoomId?: string | null;
      }>('account:sync', params);
      if (res.ok && res.account) {
        setAccount(res.account);
        setActiveRoomId(res.activeRoomId ?? null);
        applySettings(res.account.preferences);
        soundEngine.sfxEnabled = res.account.preferences.sfxEnabled;
        soundEngine.voiceEnabled = res.account.preferences.voiceEnabled;
      }
      return res;
    },
    [emitWithAck]
  );

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      applySettings(patch);
      const res = await emitWithAck<{ ok: boolean; account?: UserAccount }>(
        'account:update_prefs',
        patch
      );
      if (res.ok && res.account) {
        setAccount(res.account);
        soundEngine.sfxEnabled = res.account.preferences.sfxEnabled;
        soundEngine.voiceEnabled = res.account.preferences.voiceEnabled;
      }
      return res;
    },
    [emitWithAck]
  );

  /** Also lists every table of this season, until another one is opened. */
  const watchLeague = useCallback((leagueId: string) => {
    wantedRef.current.leagueId = leagueId;
    refreshRooms();
  }, []);

  /** Gives up the search for four real people. */
  const leaveQuick = useCallback(() => {
    socketRef.current?.emit('quick:leave', {});
    quickSinceRef.current = null;
    setQuick(null);
  }, []);

  /** `quiet`: the caller shows what went wrong. */
  const joinRoom = useCallback(
    async (params: JoinParams, quiet = false) => {
      soundEngine.unlock();
      soundEngine.cancelAll();
      audioRef.current.reset();
      lastChatIdRef.current = undefined;
      const res = await emitWithAck<JoinAnswer>('room:join', params, quiet);
      if (res.ok && quickSinceRef.current !== null) leaveQuick();
      return res;
    },
    [emitWithAck, leaveQuick]
  );

  const updateSettings = useCallback((settings: Partial<MatchSettings>) => {
    socketRef.current?.emit('room:update_settings', settings);
  }, []);

  const setSeat = useCallback(
    (seat: Seat, to: 'open' | 'bot') => emitWithAck('room:set_seat', { seat, to }),
    [emitWithAck]
  );

  const switchSeat = useCallback((seat: Seat) => {
    socketRef.current?.emit('room:switch_seat', seat);
  }, []);

  const startGame = useCallback(() => {
    soundEngine.unlock();
    soundEngine.cancelAll();
    void emitWithAck<{ ok: boolean; code?: string }>('game:start', {}).then((res) => {
      if (res.code === 'NOT_ALLOWED') showToast('كل اللاعبين في الجلسة لازم يكونون في الدوري، والدوري شغال');
    });
  }, [emitWithAck, showToast]);

  const cutDeckAction = useCallback(
    (cutIndex: number) => emitWithAck('game:cut', cutIndex),
    [emitWithAck]
  );

  const bid = useCallback(
    (action: BidActionType, suit?: Suit) => {
      return emitWithAck('game:bid', { action, suit });
    },
    [emitWithAck]
  );

  const doubleAction = useCallback(
    (action: DoubleActionType, openMode?: HokmOpenMode) => {
      return emitWithAck('game:double', { action, openMode });
    },
    [emitWithAck]
  );

  const declareProjectsAction = useCallback(
    (input?: string[] | Partial<Record<ProjectType, number>>) => {
      return emitWithAck('game:declare_projects', input);
    },
    [emitWithAck]
  );

  const playCardAction = useCallback(
    (
      cardId: string,
      options?: {
        projectCounts?: Partial<Record<ProjectType, number>>;
        declareEkka?: boolean;
      }
    ) => {
      const hasCounts =
        options?.projectCounts &&
        Object.values(options.projectCounts).some((v) => typeof v === 'number' && v > 0);
      if (hasCounts || options?.declareEkka) {
        return emitWithAck('game:play_card', {
          cardId,
          projectCounts: hasCounts ? options?.projectCounts : undefined,
          declareEkka: options?.declareEkka || undefined,
        });
      }
      return emitWithAck('game:play_card', cardId);
    },
    [emitWithAck]
  );

  const claimSawaAction = useCallback(
    () => emitWithAck('game:sawa'),
    [emitWithAck]
  );

  const acceptSawaAction = useCallback(
    () => emitWithAck('game:sawa_accept'),
    [emitWithAck]
  );

  const takeTrickAction = useCallback(() => {
    return emitWithAck('game:take_trick');
  }, [emitWithAck]);

  const openQaydAction = useCallback(
    () => emitWithAck('game:qayd_open'),
    [emitWithAck]
  );

  const cancelQaydAction = useCallback(() => {
    soundEngine.cancelAll();
    return emitWithAck('game:qayd_cancel');
  }, [emitWithAck]);

  const submitQaydAction = useCallback(
    (claim: QaydClaim) => emitWithAck('game:qayd_submit', claim),
    [emitWithAck]
  );

  const quickQaydAction = useCallback(
    (kind: 'wrong_sawa' | 'wrong_ekka') => emitWithAck('game:qayd_quick', kind),
    [emitWithAck]
  );

  const dismissQaydVerdictAction = useCallback(() => {
    return emitWithAck('game:qayd_dismiss');
  }, [emitWithAck]);

  const nextRound = useCallback(() => {
    soundEngine.cancelAll();
    socketRef.current?.emit('game:next_round');
  }, []);

  const toggleAutoPlay = useCallback(() => {
    socketRef.current?.emit('game:toggle_auto_play');
  }, []);

  const returnFromAfk = useCallback(() => {
    socketRef.current?.emit('game:return_from_afk');
  }, []);

  const sendChat = useCallback(
    (text: string) => emitWithAck<{ ok: boolean; error?: string }>('chat:send', text),
    [emitWithAck]
  );

  const sendEmote = useCallback((id: string) => {
    socketRef.current?.emit('emote:send', id);
  }, []);

  /** Null once the search has started. */
  const joinQueue = useCallback(async (): Promise<OnlineFailure | null> => {
    const res = await emitWithAck<{ ok: true } | OnlineFailure>('queue:join', {});
    return res.ok ? null : { ...res, code: res.code ?? 'UNAVAILABLE' };
  }, [emitWithAck]);

  const leaveQueue = useCallback(() => {
    socketRef.current?.emit('queue:leave', {});
    setQueue(null);
  }, []);

  /** Null once the search has started. */
  const joinQuick = useCallback(async (playerName: string): Promise<OnlineFailure | null> => {
    soundEngine.unlock();
    quickSinceRef.current = Date.now();
    const res = await emitWithAck<{ ok: true } | OnlineFailure>('quick:join', { playerName });
    if (res.ok) return null;
    quickSinceRef.current = null;
    return { ...res, code: res.code ?? 'UNAVAILABLE' };
  }, [emitWithAck]);

  const reportPlayer = useCallback(
    (seat: Seat, reason: PlayerReportReason) =>
      emitWithAck<{ ok: true } | OnlineFailure>('player:report', { seat, reason }),
    [emitWithAck]
  );

  const clearRankedResult = useCallback(() => setRankedResult(null), []);

  const leaveRoom = useCallback(() => {
    soundEngine.cancelAll();
    socketRef.current?.emit('room:leave');
    refreshRooms(); // the list is not sent during a game
    dropHeld();
    setMatch(null);
    setMeta(EMPTY_META);
    setActiveRoomId(null);
    audioRef.current.reset();
    lastChatIdRef.current = undefined;
  }, [refreshRooms]);

  return {
    connected,
    sessionExpired,
    account,
    activeRoomId,
    rooms,
    match,
    meta,
    toast,
    showToast,
    notice,
    told,
    queue,
    quick,
    joinQuick,
    leaveQuick,
    rankedResult,
    clearRankedResult,
    joinQueue,
    leaveQueue,
    reportPlayer,
    syncAccount,
    updatePreferences,
    refreshRooms,
    watchLeague,
    joinRoom,
    updateSettings,
    setSeat,
    switchSeat,
    startGame,
    cutDeckAction,
    bid,
    doubleAction,
    declareProjectsAction,
    playCardAction,
    claimSawaAction,
    acceptSawaAction,
    takeTrickAction,
    openQaydAction,
    cancelQaydAction,
    submitQaydAction,
    quickQaydAction,
    dismissQaydVerdictAction,
    nextRound,
    toggleAutoPlay,
    returnFromAfk,
    sendChat,
    sendEmote,
    leaveRoom,
  };
}
