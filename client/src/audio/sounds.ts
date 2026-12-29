import { picturesReady, rugReady } from '../components/cards/cardAssets';
import { emoteOf, type Emote, type Seat, type SeatPlayer } from '@kammelhom/engine';
import { FLIGHT_MS, LANDING_AT, hitMs } from '../animations/cardMotion';
import {
  BALOOT_VOICE_ACTORS,
  VoiceActorId,
  VoiceClipName,
  assignMatchVoiceActors,
  getVoiceClipUrl,
} from './voiceActors';
import { onSettings, settings } from '../settings';
import { Ambience } from './ambience';

/** Effects are chosen and rendered with `npm run sounds` (client/src/dev/SoundLab.tsx). */
const sfx = (name: string) => `assets/audio/${name}.wav`;

export const SFX = {
  cardPick: sfx('card-pick'),
  uiClick: sfx('ui-tap'),
  uiMain: sfx('ui-main'),
  uiSwitch: sfx('ui-switch'),
  uiOpen: sfx('ui-open'),
  uiClose: sfx('ui-close'),
  chatPing: sfx('chat-ping'),
  roundWin: sfx('round-win'),
  roundLose: sfx('round-lose'),
  matchWin: sfx('match-win'),
  matchLose: sfx('match-lose'),
  kabootWin: sfx('kaboot'),
  kabootLose: sfx('kaboot-lose'),
  sun: sfx('bid-sun'),
  hokm: sfx('bid-hokm'),
  double: sfx('bid-double'),
  triple: sfx('bid-triple'),
  four: sfx('bid-four'),
  qahwa: sfx('bid-qahwa'),
  sawa: sfx('sawa'),
  floorFlip: sfx('floor-flip'),
  qaydOpen: sfx('qayd-open'),
  qaydWin: sfx('qayd-win'),
  qaydFail: sfx('qayd-fail'),
  rankUp: sfx('rank-up'),
  rankDown: sfx('rank-down'),
  myTurn: sfx('my-turn'),
  timeLow: sfx('time-low'),
  matchFound: sfx('match-found'),
  seatTaken: sfx('seat-taken'),
  playerJoin: sfx('player-join'),
  playerLeave: sfx('player-leave'),
  messagePop: sfx('message-pop'),
  countTick: sfx('count-tick'),
  countEnd: sfx('count-end'),
  rankReveal: sfx('rank-reveal'),
  project: sfx('project'),
  baloot: sfx('baloot'),
} as const;

const EMOTE_SOUND_URLS: Record<Emote['sound'], string> = {
  cheer: sfx('emote-cheer'),
  fire: sfx('emote-fire'),
  laugh: sfx('emote-laugh'),
  wow: sfx('emote-wow'),
  sad: sfx('emote-sad'),
  grumble: sfx('emote-grumble'),
  think: sfx('emote-think'),
  hurry: sfx('emote-hurry'),
  coffee: sfx('emote-coffee'),
  love: sfx('emote-love'),
  win: sfx('emote-win'),
  friendly: sfx('emote-friendly'),
};

/**
 * How loud each sound is heard (its strongest 40 ms, in dB) and how much it weighs. The engine measures the file and
 * turns it up or down to this, so a new recording needs no new number. A played card is heard at -24.5, a voice at -12.
 * Two melodies never play together: the heavier one wins, and of two equals the newer. 0 is a knock, which fits anywhere.
 * The card sounds and سوا are not here: they play as they were recorded.
 */
const MIX: Record<string, readonly [heardDb: number, weight: number]> = {
  [SFX.uiClick]: [-31, 0], [SFX.uiMain]: [-31, 0], [SFX.uiSwitch]: [-31, 0], [SFX.uiOpen]: [-31, 0], [SFX.uiClose]: [-31, 0],
  [SFX.countTick]: [-31, 0], [SFX.countEnd]: [-31, 0], [SFX.timeLow]: [-28, 0], [SFX.seatTaken]: [-27.5, 0],
  [SFX.myTurn]: [-31, 1], [SFX.chatPing]: [-27.5, 1], [SFX.messagePop]: [-27.5, 0],
  [SFX.playerJoin]: [-27.5, 1], [SFX.playerLeave]: [-27.5, 1],
  ...Object.fromEntries(Object.values(EMOTE_SOUND_URLS).map((url) => [url, [-25, 1]])),
  [SFX.project]: [-24, 2], [SFX.baloot]: [-24, 3],
  [SFX.sun]: [-23, 3], [SFX.hokm]: [-23, 3], [SFX.double]: [-22.5, 4], [SFX.triple]: [-22, 5], [SFX.four]: [-21.5, 6],
  [SFX.qaydOpen]: [-23, 4], [SFX.qaydFail]: [-21.5, 4], [SFX.qaydWin]: [-20.5, 4],
  [SFX.roundLose]: [-21.5, 5], [SFX.roundWin]: [-20.5, 5], [SFX.matchFound]: [-20.5, 5],
  [SFX.rankDown]: [-21.5, 9], [SFX.rankUp]: [-20.5, 9], [SFX.rankReveal]: [-19, 9],
  [SFX.qahwa]: [-19.5, 7], [SFX.kabootLose]: [-20, 8], [SFX.kabootWin]: [-19, 8],
  [SFX.matchLose]: [-20, 9], [SFX.matchWin]: [-19, 9],
};

const takes = (name: string, count: number): readonly string[] =>
  Array.from({ length: count }, (_, i) => sfx(`${name}${i + 1}`));

/** Many takes of each card sound, so a round never sounds mechanical. */
export const CARD_PLAY_SOUND_URLS = takes('card', 5);
export const DEAL_SOUND_URLS = takes('deal', 3);
export const COLLECT_SOUND_URLS = takes('collect', 2);
export const CARD_SELECT_SOUND_URLS = takes('card-select', 3);

/** What a pressed button can sound like (chosen in pressFeedback.ts). One family, equally loud. */
export type PressSound = 'tap' | 'main' | 'switch' | 'open' | 'close';
const PRESS_SOUND_URLS: Record<PressSound, string> = {
  tap: SFX.uiClick,
  main: SFX.uiMain,
  switch: SFX.uiSwitch,
  open: SFX.uiOpen,
  close: SFX.uiClose,
};

/** Random order like shuffled cards: a take only comes back after most of the others have played. */
export function createTakePicker(urls: readonly string[]): (rng?: () => number) => string {
  const recent: string[] = [];
  const memory = Math.floor(urls.length * 0.6);
  return (rng = Math.random) => {
    const free = urls.filter((u) => !recent.includes(u));
    const url = free[Math.min(free.length - 1, Math.floor(rng() * free.length))];
    recent.push(url);
    if (recent.length > memory) recent.shift();
    return url;
  };
}

/** An effect that could not start within this time (still loading, or sound was paused) is dropped, not played late. */
const MAX_LATE_SEC = 0.4;
const FADE_SEC = 0.03;
/** A small sound waits at most this long for the cards to be quiet. */
const MAX_CARD_WAIT_SEC = 0.9;
/** The turn sound waits this long after the last card or word, so a quick player never hears it. */
const TURN_WAIT_SEC = 0.7;
/** Reactions and results step back to this while somebody speaks. */
const DUCKED = 0.55;
/** Everything but voices and buttons sinks to this from just before a card touches the rug until it is quiet. */
const BEHIND_CARDS = 0.25;
const BEFORE_SNAP_SEC = 0.06;
/** A melody that has to make room dies away this fast. */
const DIE_AWAY_SEC = 0.12;
/** The music of a result ends like this when the next round starts. Results weigh `RESULT` or more. */
const MUSIC_END_SEC = 0.3;
const RESULT = 5;

/** What the phone does in the hand, in ms: shake, rest, shake... A longer shake feels stronger. */
const SHAKES = {
  lift: [12],
  land: [22],
  turn: [12, 98, 25], // on the two strings of `my-turn`
  win: [40, 60, 40, 60, 90],
  warning: [50, 80, 50],
};

const MUTED_KEY = 'kammelhom.muted';
function storedMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

/** `card` and `result` follow the effects slider. */
type Channel = 'card' | 'sfx' | 'result' | 'voice' | 'social' | 'button';

/** The ear hears loudness in steps, so half way on a slider is a quarter of the signal. 100 changes nothing. */
export const sliderGain = (percent: number): number => (percent / 100) ** 2;

/** Sounds that never play over a card. Turn and time also stop once the player has acted, an emote when the next one comes. */
type Soft = 'soft' | 'turn' | 'time' | 'emote';

interface PlayOptions {
  delaySec?: number;
  volume?: number;
  maxDurationSec?: number;
  channel?: Channel;
  rate?: number;
  maxLateSec?: number;
  soft?: Soft;
}

interface Mixer {
  master: GainNode;
  effects: GainNode;
  voice: GainNode;
  social: GainNode;
  button: GainNode;
  /** In front of `effects` and `social`. */
  duckResult: GainNode;
  duckSocial: GainNode;
  /** Behind those two, for the landing cards. */
  dipEffects: GainNode;
  dipSocial: GainNode;
}

interface Playing {
  gain: GainNode;
  startAt: number;
  endAt: number;
  /** After this only its last ring is left. */
  heardUntil: number;
  weight: number;
  soft?: Soft;
}

const BLOCK_SEC = 0.04;
const measured = new WeakMap<AudioBuffer, { rms: number; heardSec: number }>();
/** The strongest 40 ms of a recording, and when it has fallen 20 dB below that. */
function measure(buf: AudioBuffer): { rms: number; heardSec: number } {
  let m = measured.get(buf);
  if (m) return m;
  const d = buf.getChannelData(0);
  const block = Math.round(buf.sampleRate * BLOCK_SEC);
  const power = new Float32Array(d.length);
  let sum = 0;
  let top = 0;
  for (let i = 0; i < d.length; i++) {
    sum += d[i] ** 2 - (i < block ? 0 : d[i - block] ** 2);
    power[i] = sum / block;
    top = Math.max(top, power[i]);
  }
  let last = d.length - 1;
  while (last > 0 && power[last] <= top / 100) last--;
  m = { rms: Math.sqrt(top), heardSec: top ? last / buf.sampleRate : buf.duration };
  measured.set(buf, m);
  return m;
}

/** The recording as it is, only a touch louder or softer each time. */
const humanise = (volume: number, rng: () => number = Math.random) => ({
  volume: volume * (0.9 + rng() * 0.1),
});

/**
 * Web Audio scheduler for effects and voice calls. It tracks every active node and timer
 * so `cancelAll()` can stop obsolete sounds on state change or unmount.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();
  private activeNodes = new Map<AudioBufferSourceNode, Playing>();
  private mixer: Mixer | null = null;
  /** When the last card sound is over, on the context's clock. */
  private cardsUntil = 0;
  /** When cards are heard, now and next. */
  private cardTimes: { from: number; until: number }[] = [];
  private turnTimer = 0;
  private timeLowTimer = 0;
  private landTimer = 0;
  private lastPlayed = new Map<string, number>();
  private sequenceGeneration = 0;
  private seatActors: Record<Seat, VoiceActorId> = assignMatchVoiceActors('init');
  private activeMatchSeed = '';
  private isMuted = storedMuted();
  private muteWatchers = new Set<() => void>();
  public sfxEnabled = true;
  public voiceEnabled = true;
  private unlocked = false;
  private pickCard = createTakePicker(CARD_PLAY_SOUND_URLS);
  private pickDeal = createTakePicker(DEAL_SOUND_URLS);
  private pickCollect = createTakePicker(COLLECT_SOUND_URLS);
  private pickSelect = createTakePicker(CARD_SELECT_SOUND_URLS);
  /** Voices wait for each other: two people never talk at once. */
  private voiceQueue: Promise<void> = Promise.resolve();
  private voiceBusyUntil = 0;
  /** Sound lab: told about every sound as it is scheduled (seconds from now, and its length). */
  public onPlay: ((url: string, inSec: number, durationSec: number) => void) | null = null;

  /** The quiet fire. Not one of the effects: a new state or a new round does not stop it. */
  public readonly ambience = new Ambience({
    isMuted: () => this.isMuted,
    output: () => this.mixer?.master ?? null,
  });

  constructor() {
    onSettings(() => this.applyVolumes());
  }

  public get muted(): boolean {
    return this.isMuted;
  }

  public set muted(muted: boolean) {
    this.setMuted(muted);
  }

  /** Remembered on this device. Muting also stops what is playing. */
  public setMuted(muted: boolean): void {
    if (muted === this.isMuted) return;
    this.isMuted = muted;
    try {
      localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
    } catch {
      // Private windows may refuse
    }
    if (muted) this.cancelAll();
    this.ambience.update();
    for (const tell of this.muteWatchers) tell();
  }

  public onMuted(listener: () => void): () => void {
    this.muteWatchers.add(listener);
    return () => void this.muteWatchers.delete(listener);
  }

  private buildMixer(ctx: AudioContext): Mixer {
    const to = (next: AudioNode) => {
      const gain = ctx.createGain();
      gain.connect(next);
      return gain;
    };
    const master = to(ctx.destination);
    const effects = to(master);
    const social = to(master);
    const dipEffects = to(effects);
    const dipSocial = to(social);
    return {
      master, effects, social, dipEffects, dipSocial,
      voice: to(master), button: to(master), duckResult: to(dipEffects), duckSocial: to(dipSocial),
    };
  }

  /** At once for a new context, and without a click while something plays. */
  private applyVolumes(first = false): void {
    if (!this.ctx || !this.mixer) return;
    const s = settings();
    const levels = {
      master: s.masterVolume, effects: s.effectsVolume, voice: s.voiceVolume, social: s.socialVolume, button: s.buttonVolume,
    };
    for (const [name, percent] of Object.entries(levels)) {
      const { gain } = this.mixer[name as keyof typeof levels];
      if (first) gain.value = sliderGain(percent);
      else {
        gain.cancelScheduledValues(this.ctx.currentTime);
        gain.setTargetAtTime(sliderGain(percent), this.ctx.currentTime, 0.015);
      }
    }
  }

  private inputOf(channel: Channel): GainNode {
    const m = this.mixer!;
    return { card: m.effects, sfx: m.dipEffects, result: m.duckResult, voice: m.voice, social: m.duckSocial, button: m.button }[channel];
  }

  /** Locks one consistent voice per seat for the entire match. */
  public setMatchSeed(matchSeed: string): Record<Seat, VoiceActorId> {
    if (this.activeMatchSeed !== matchSeed) {
      this.activeMatchSeed = matchSeed;
      this.seatActors = assignMatchVoiceActors(matchSeed);
    }
    return this.seatActors;
  }

  public syncSeatActors(
    matchSeed: string,
    players: Record<Seat, SeatPlayer>
  ): Record<Seat, VoiceActorId> {
    this.setMatchSeed(matchSeed);
    const updated: Record<Seat, VoiceActorId> = { ...this.seatActors };
    for (const s of [0, 1, 2, 3] as Seat[]) {
      const candidate = players[s]?.voiceActor;
      if (
        candidate &&
        (BALOOT_VOICE_ACTORS as readonly string[]).includes(candidate)
      ) {
        updated[s] = candidate as VoiceActorId;
      }
    }
    this.seatActors = updated;
    return this.seatActors;
  }

  /** Plays a short sample voice clip in Account Settings so players can audition actors. */
  public previewVoice(actor: VoiceActorId): void {
    this.unlock();
    this.scheduleFile(getVoiceClipUrl(actor, 'sun'), { volume: 0.92, channel: 'voice', maxLateSec: 3 });
  }

  public getSeatActor(seat: Seat): VoiceActorId {
    return this.seatActors[seat];
  }

  /** Files asked for before the first touch, when they cannot be decoded yet. */
  private early = new Map<string, Promise<Response>>();

  /** Downloads the button sounds with the page, so even the first press can be heard. */
  public prefetch(): void {
    for (const url of Object.values(PRESS_SOUND_URLS)) {
      const file = fetch(url);
      file.catch(() => this.early.delete(url));
      this.early.set(url, file);
    }
  }

  /** True once the phone lets sound play. */
  public get ready(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Must be invoked from a user pointer/key gesture before audio playback. */
  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.mixer = this.buildMixer(this.ctx);
        this.applyVolumes(true);
      }
    }
    void this.running();
    this.ambience.update();
    if (!this.unlocked) {
      this.unlocked = true;
      const coreSfx = [
        ...CARD_PLAY_SOUND_URLS,
        ...DEAL_SOUND_URLS,
        ...COLLECT_SOUND_URLS,
        ...CARD_SELECT_SOUND_URLS,
        SFX.floorFlip,
        ...Object.values(PRESS_SOUND_URLS),
        SFX.chatPing,
        SFX.cardPick,
        SFX.sawa,
      ];
      // Then the pictures, and then the rest, so a result is ready before the first round ends.
      const core = rugReady.then(() => Promise.all(coreSfx.map((url) => this.loadBuffer(url))));
      void Promise.all([core, picturesReady]).then(() => {
        for (const url of [...Object.values(SFX), ...Object.values(EMOTE_SOUND_URLS)]) void this.loadBuffer(url);
      });
    }
  }

  /** Resumes a paused context (a phone call, a locked screen: iOS says `interrupted`). True once sound can play. */
  private async running(): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx) return false;
    if (ctx.state !== 'running') {
      const giveUp = new Promise<void>((ok) => setTimeout(ok, MAX_LATE_SEC * 1000));
      await Promise.race([ctx.resume().catch(() => {}), giveUp]);
    }
    return (ctx.state as AudioContextState) === 'running';
  }

  /** Sound lab: use this sound for `url` until the page reloads, or go back to the file. */
  public setOverride(url: string, samples: Float32Array<ArrayBuffer> | null, sampleRate = 44100): void {
    this.bufferCache.delete(url);
    if (!samples || !this.ctx) return;
    const buf = this.ctx.createBuffer(1, samples.length, sampleRate);
    buf.copyToChannel(samples, 0);
    this.bufferCache.set(url, buf);
  }

  private getReadyContext(): AudioContext | null {
    return this.muted || !this.unlocked ? null : this.ctx;
  }

  /** Clips the server doesn't have (voices are not part of the source), so they are asked for once. */
  private missing = new Set<string>();

  private async loadBuffer(url: string): Promise<AudioBuffer | null> {
    const existing = this.bufferCache.get(url);
    if (existing) return existing;

    const inFlight = this.loadingPromises.get(url);
    if (inFlight) return inFlight;

    const ctx = this.ctx;
    if (!ctx || this.missing.has(url)) return null;

    const early = this.early.get(url);
    this.early.delete(url);
    const promise = (early ?? fetch(url))
      .then((res) => {
        if (res.status === 404) this.missing.add(url);
        return res.ok ? res.arrayBuffer() : null;
      })
      .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
      .then((buf) => {
        if (buf) this.bufferCache.set(url, buf);
        this.loadingPromises.delete(url);
        return buf;
      })
      .catch(() => {
        this.loadingPromises.delete(url);
        return null;
      });

    this.loadingPromises.set(url, promise);
    return promise;
  }

  private startDecodedBuffer(
    buffer: AudioBuffer,
    targetTime: number,
    volume: number,
    { channel = 'sfx', maxDurationSec, rate = 1, soft }: PlayOptions = {},
    weight = 0
  ): number {
    if (this.muted || !this.ctx) return 0;
    const now = this.ctx.currentTime;
    const startAt = Math.max(now, targetTime);
    const heardUntil = startAt + measure(buffer).heardSec / rate;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, startAt);
    const effectiveDuration =
      maxDurationSec && maxDurationSec < buffer.duration ? maxDurationSec : buffer.duration;

    if (maxDurationSec && maxDurationSec < buffer.duration) {
      const fadeStart = startAt + Math.max(0.05, maxDurationSec - 0.12);
      gain.gain.setValueAtTime(volume, fadeStart);
      gain.gain.linearRampToValueAtTime(0.001, startAt + maxDurationSec);
    }

    src.connect(gain);
    gain.connect(this.inputOf(channel));
    this.activeNodes.set(src, { gain, startAt, endAt: startAt + effectiveDuration / rate, heardUntil, weight, soft });
    src.onended = () => {
      this.activeNodes.delete(src);
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // ignore already-disconnected nodes
      }
    };

    try {
      if (maxDurationSec) {
        src.start(startAt, 0, maxDurationSec);
      } else {
        src.start(startAt);
      }
      // Cards, results, قيد and calls. Not buttons, chat or reminders.
      if (channel !== 'button' && channel !== 'social' && soft !== 'turn' && soft !== 'time') {
        this.ambience.makeRoom(startAt, startAt + effectiveDuration / rate, now);
      }
      return startAt + effectiveDuration;
    } catch {
      this.activeNodes.delete(src);
      return startAt;
    }
  }

  /**
   * Schedules a decoded AudioBuffer at exact Web Audio timestamp `ctx.currentTime + delaySec`.
   */
  public scheduleFile(
    url: string,
    options?: PlayOptions
  ): void {
    const channel = options?.channel ?? 'sfx';
    if (channel === 'voice' ? !this.voiceEnabled : !this.sfxEnabled) return;
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const gen = this.sequenceGeneration;
    const delaySec = Math.max(0, options?.delaySec ?? 0);
    const [heardDb, weight] = MIX[url] ?? [null, 0];
    const targetTime = ctx.currentTime + delaySec;

    const cached = this.bufferCache.get(url);
    const start = (buf: AudioBuffer, at: number) => {
      if (!this.makeRoom(at, at + measure(buf).heardSec, weight)) return;
      // For a sound in the mix `volume` only varies it; for the others it is the volume itself.
      const level = heardDb === null ? 1 : 10 ** (heardDb / 20) / (measure(buf).rms || 1);
      this.startDecodedBuffer(buf, at, Math.min(1, (options?.volume ?? 1) * level), options, weight);
      this.onPlay?.(url, Math.max(0, at - ctx.currentTime), buf.duration);
    };
    if (cached && ctx.state === 'running') {
      start(cached, targetTime);
      return;
    }

    // Real time, because the context's own clock stands still while it is paused.
    const asked = performance.now();
    void Promise.all([this.loadBuffer(url), this.running()]).then(([buf, running]) => {
      if (!buf || !running || gen !== this.sequenceGeneration) return;
      const inSec = delaySec - (performance.now() - asked) / 1000;
      if (-inSec > (options?.maxLateSec ?? MAX_LATE_SEC)) return;
      start(buf, ctx.currentTime + inSec);
    });
  }

  /** Two melodies never play together. False if a heavier one is heard then. */
  private makeRoom(at: number, until: number, weight: number): boolean {
    if (!weight) return true;
    const others = [...this.activeNodes].filter(([, p]) => p.weight && p.startAt < until && Math.min(p.heardUntil, p.endAt) > at);
    if (others.some(([, p]) => p.weight > weight)) return false;
    for (const [node] of others) this.fadeOut(node, Math.max(at, this.ctx!.currentTime + DIE_AWAY_SEC));
    return true;
  }

  /** The next round starts: the music of the last result fades away. */
  public endMusic(): void {
    const end = (this.ctx?.currentTime ?? 0) + MUSIC_END_SEC;
    for (const [node, { weight }] of this.activeNodes) if (weight >= RESULT) this.fadeOut(node, end, MUSIC_END_SEC);
  }

  /** Cancels all active/scheduled audio nodes, timers, and pending async voice chains. */
  public cancelAll(): void {
    this.sequenceGeneration += 1;
    this.voiceBusyUntil = 0;
    this.cardsUntil = 0;
    this.cardTimes = [];
    clearTimeout(this.turnTimer);
    clearTimeout(this.timeLowTimer);
    clearTimeout(this.landTimer);

    const now = this.ctx?.currentTime ?? 0;
    for (const node of this.activeNodes.keys()) this.fadeOut(node, now + FADE_SEC);
    this.activeNodes.clear();
    this.ambience.clearRoom();
    if (!this.mixer) return;
    const { duckResult, duckSocial, dipEffects, dipSocial } = this.mixer;
    for (const { gain } of [duckResult, duckSocial, dipEffects, dipSocial]) {
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(1, now, 0.03);
    }
  }

  /** Silent by `end`, after a very short fade: cutting a sound dead is heard as a click. */
  private fadeOut(node: AudioBufferSourceNode, end: number, fadeSec = DIE_AWAY_SEC): void {
    const playing = this.activeNodes.get(node);
    if (!this.ctx || !playing || end >= playing.endAt) return; // a second call must not make it last longer
    playing.endAt = end;
    const now = this.ctx.currentTime;
    const { gain } = playing.gain;
    try {
      if (playing.startAt > now) node.stop(now);
      else {
        const volume = gain.value;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(volume, now);
        gain.setValueAtTime(volume, Math.max(now, end - fadeSec));
        gain.linearRampToValueAtTime(0, end);
        node.stop(end);
      }
    } catch {
      // ignore stopped nodes
    }
  }

  /** The cards come first: small sounds are gone before one of these starts, and wait until it is over. */
  private playCards(url: string, options: PlayOptions): void {
    if (this.ctx && !this.muted && this.sfxEnabled) {
      const startAt = this.ctx.currentTime + (options.delaySec ?? 0);
      this.cardsUntil = Math.max(this.cardsUntil, startAt + (this.bufferCache.get(url)?.duration ?? 0.4));
      for (const [node, { soft }] of this.activeNodes) {
        if (soft) this.fadeOut(node, Math.max(startAt, this.ctx.currentTime + FADE_SEC));
      }
      this.sinkBehind(url, startAt);
    }
    this.scheduleFile(url, { ...options, channel: 'card' });
  }

  /** The bigger sounds are not stopped by a card. They sink under it and come back. */
  private sinkBehind(url: string, startAt: number): void {
    const now = this.ctx!.currentTime;
    const buf = this.bufferCache.get(url);
    const from = Math.max(startAt, startAt + this.snapTime(url) - BEFORE_SNAP_SEC);
    this.cardTimes = [...this.cardTimes.filter((c) => c.until > now), { from, until: startAt + (buf ? measure(buf).heardSec : 0.4) }];
    const { dipEffects, dipSocial } = this.mixer!;
    for (const { gain } of [dipEffects, dipSocial]) {
      gain.cancelScheduledValues(now);
      let until = -Infinity;
      for (const card of [...this.cardTimes].sort((a, b) => a.from - b.from)) {
        if (card.from > until && until > now) gain.setTargetAtTime(1, until, 0.12);
        if (card.from > until) gain.setTargetAtTime(BEHIND_CARDS, Math.max(now, card.from), 0.025);
        until = Math.max(until, card.until);
      }
      gain.setTargetAtTime(1, until, 0.12);
    }
  }

  private playSoft(url: string, options: PlayOptions): void {
    const wait = Math.max(0, this.cardsUntil - (this.ctx?.currentTime ?? 0));
    if (wait > MAX_CARD_WAIT_SEC) return;
    this.scheduleFile(url, { soft: 'soft', ...options, delaySec: Math.max(wait, options.delaySec ?? 0) });
  }

  /** True if this was asked for less than `ms` ago. */
  private tooSoon(name: string, ms: number): boolean {
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) ?? -Infinity) < ms) return true;
    this.lastPlayed.set(name, now);
    return false;
  }

  private duck(from: number, to: number): void {
    if (!this.mixer) return;
    for (const { gain } of [this.mixer.duckResult, this.mixer.duckSocial]) {
      gain.setTargetAtTime(DUCKED, from, 0.03);
      gain.setTargetAtTime(1, to, 0.12);
    }
  }

  /** Seconds from the start of a loaded recording to its hardest hit. */
  private snapTime(url: string): number {
    const buf = this.bufferCache.get(url);
    if (!buf) return 0;
    const d = buf.getChannelData(0);
    let at = 0;
    for (let i = 1; i < d.length; i++) if (Math.abs(d[i]) > Math.abs(d[at])) at = i;
    return at / buf.sampleRate;
  }

  /** A played card, heard when it touches the table rather than when it leaves the hand. */
  public playCardLanding(own: boolean, rng: () => number = Math.random): string {
    const url = this.pickCard(rng);
    const flight = own ? FLIGHT_MS.own : FLIGHT_MS.other;
    // The paper slides while the card flies, and its snap falls on the landing.
    const delaySec = Math.max(0, (flight * LANDING_AT) / 1000 - this.snapTime(url));
    if (own) this.endMyTurn();
    this.playCards(url, { delaySec, ...humanise(0.6, rng) });
    return url;
  }

  /** The card I threw is felt at the moment it touches the table, together with its snap. */
  public feelCardLanding(): void {
    clearTimeout(this.landTimer);
    this.landTimer = setTimeout(() => this.vibrate('land'), hitMs(true)) as unknown as number;
  }

  /** One slide per packet leaving the deck, in step with the animation. */
  public playDeal(packetsMs: readonly number[]): void {
    for (const ms of packetsMs) {
      this.playCards(this.pickDeal(), { delaySec: ms / 1000, ...humanise(0.4) });
    }
  }

  /** The floor card turning over. */
  public playFloorFlip(): void {
    this.playCards(SFX.floorFlip, { volume: 0.45 });
  }

  /** A finished trick being gathered and pulled to its winner. */
  public playCollect(delaySec = 0): void {
    this.playCards(this.pickCollect(), { ...humanise(0.5), delaySec });
  }

  /** Picking an evidence card in the Qayd inspection. */
  public playCatchCardClick(): void {
    this.scheduleFile(SFX.cardPick, { channel: 'card', volume: 0.35 });
  }

  /** A pressed button, never exactly the same twice. */
  public playPress(sound: PressSound): void {
    this.scheduleFile(PRESS_SOUND_URLS[sound], { channel: 'button', ...humanise(1), rate: 0.97 + Math.random() * 0.06, maxLateSec: 0.15 });
  }

  /** Plays the seat's locked voice clip (after server acceptance). */
  public playVoice(seat: Seat, clip: VoiceClipName, delaySec = 0): void {
    if (!this.voiceEnabled) return;
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const url = getVoiceClipUrl(this.seatActors[seat], clip);
    const gen = this.sequenceGeneration;
    const asked = performance.now();
    this.voiceQueue = this.voiceQueue.then(async () => {
      const [buf, running] = await Promise.all([this.loadBuffer(url), this.running()]);
      if (!buf || !running || gen !== this.sequenceGeneration || this.muted) return;
      const wanted = ctx.currentTime + delaySec - (performance.now() - asked) / 1000;
      const at = Math.max(ctx.currentTime, wanted, this.voiceBusyUntil + 0.05);
      if (at - wanted > 2.5) return; // too late to mean anything
      this.voiceBusyUntil = this.startDecodedBuffer(buf, at, 0.92, { channel: 'voice' });
      this.duck(at, this.voiceBusyUntil);
      this.onPlay?.(url, at - ctx.currentTime, buf.duration);
    });
  }

  /** A buy or a double. Its last beat is the seal or plate hitting the rug, so it starts with that picture (drawn 0.03 s later) or not at all. */
  public playStamp(stamp: 'sun' | 'hokm' | 'double' | 'triple' | 'four' | 'qahwa'): void {
    this.scheduleFile(SFX[stamp], { delaySec: 0.03, maxLateSec: 0.1 });
  }

  /** Sawa reveal. */
  public playSawa(): void {
    this.scheduleFile(SFX.sawa, { channel: 'card', volume: 0.5 });
  }

  /** A card is lifted in the hand: quieter than one played on the table. */
  public playCardSelect(): void {
    this.callOffMyTurn();
    this.vibrate('lift');
    this.scheduleFile(this.pickSelect(), { channel: 'card', ...humanise(0.45), maxLateSec: 0.15 });
  }

  /** The Qayd inspection opened. */
  public playCatchBoardOpen(): void {
    this.scheduleFile(SFX.qaydOpen, {
      channel: 'result',
      maxDurationSec: 1.2,
    });
  }

  /** Qayd verdict. */
  public playQaydVerdict(valid: boolean): void {
    this.scheduleFile(valid ? SFX.qaydWin : SFX.qaydFail, {
      channel: 'result',
    });
  }

  /** Round over. */
  public playRoundResult(won: boolean, delaySec = 0): void {
    this.scheduleFile(won ? SFX.roundWin : SFX.roundLose, {
      channel: 'result',
      delaySec,
    });
  }

  /** Kaboot. */
  public playKaboot(won: boolean, delaySec = 0): void {
    this.scheduleFile(won ? SFX.kabootWin : SFX.kabootLose, {
      channel: 'result',
      delaySec,
    });
  }

  /** Match over. */
  public playMatchResult(won: boolean): void {
    this.scheduleFile(won ? SFX.matchWin : SFX.matchLose, {
      channel: 'result',
    });
  }

  /** Rank went up or down. */
  public playRankChange(up: boolean): void {
    this.scheduleFile(up ? SFX.rankUp : SFX.rankDown, {
      channel: 'result',
    });
  }

  /** New chat message. */
  public playChatPing(): void {
    if (!this.tooSoon('chat', 250)) this.playSoft(SFX.chatPing, { channel: 'social' });
  }

  /** My own message appears. */
  public playMessagePop(): void {
    if (!this.tooSoon('chat', 250)) this.playSoft(SFX.messagePop, { channel: 'social' });
  }

  /** An emote by its id. One that is not known here makes a small neutral sound. */
  public playEmote(id: string): void {
    if (this.tooSoon('emote', 350)) return;
    const kind = emoteOf(id)?.sound;
    this.stopSoft('emote'); // two tunes at once are only noise
    this.playSoft((kind && EMOTE_SOUND_URLS[kind]) ?? SFX.messagePop, { channel: 'social', soft: 'emote', ...humanise(1) });
  }

  public playJoin(): void {
    if (!this.tooSoon('people', 400)) this.playSoft(SFX.playerJoin, { channel: 'social' });
  }

  public playLeave(): void {
    if (!this.tooSoon('people', 400)) this.playSoft(SFX.playerLeave, { channel: 'social' });
  }

  /** When the cards, the voices and the bigger melodies are over. */
  private quietAt(): number {
    const melodies = [...this.activeNodes.values()].filter((p) => p.weight > 1).map((p) => Math.min(p.heardUntil, p.endAt));
    return Math.max(this.cardsUntil, this.voiceBusyUntil, ...melodies);
  }

  /** Waits until the cards, voices and melodies are quiet. Lifting or playing a card before that calls it off. */
  public playMyTurn(): void {
    if (!settings().turnAlert) return;
    clearTimeout(this.turnTimer);
    const now = this.ctx?.currentTime ?? 0;
    const quietAt = this.quietAt();
    const check = () => {
      const again = this.quietAt();
      if (again > quietAt) return this.playMyTurn();
      this.vibrate('turn');
      this.playSoft(SFX.myTurn, { soft: 'turn' });
    };
    this.turnTimer = setTimeout(check, (Math.max(0, quietAt - now) + TURN_WAIT_SEC) * 1000) as unknown as number;
  }

  private stopSoft(kind: Soft): void {
    for (const [node, { soft }] of this.activeNodes) {
      if (soft === kind) this.fadeOut(node, (this.ctx?.currentTime ?? 0) + FADE_SEC);
    }
  }

  /** The player is looking at the cards already. */
  private callOffMyTurn(): void {
    clearTimeout(this.turnTimer);
    this.stopSoft('turn');
  }

  /** The player has acted: no more reminders. */
  public endMyTurn(): void {
    this.callOffMyTurn();
    clearTimeout(this.timeLowTimer);
    this.stopSoft('time');
  }

  /** Warns when five seconds are left. */
  public armTimeLow(leftMs: number): void {
    clearTimeout(this.timeLowTimer);
    if (leftMs > 5000) this.timeLowTimer = setTimeout(() => this.playTimeLow(), leftMs - 5000) as unknown as number;
  }

  /** Three knocks over the last five seconds. They stop once the player acts. */
  public playTimeLow(): void {
    if (!settings().turnAlert || this.tooSoon('time', 4000)) return;
    this.vibrate('warning');
    for (const delaySec of [0, 2, 4]) this.playSoft(SFX.timeLow, { delaySec, soft: 'time' });
  }

  public playMatchFound(): void {
    if (this.tooSoon('found', 3000)) return;
    this.lastPlayed.set('chat', performance.now()); // no message sound on top
    this.playSoft(SFX.matchFound, { channel: 'result' });
  }

  /** One more player for quick play. */
  public playSeatTaken(): void {
    if (!this.tooSoon('seat', 80)) this.playSoft(SFX.seatTaken, { channel: 'result' });
  }

  /** Points counting: each step a little higher, or lower when points are lost, up to a fifth. The last one is a deeper knock. */
  public playCount(step: number, steps: number, down = false): void {
    if (step >= steps) return this.playSoft(SFX.countEnd, { channel: 'result', rate: down ? 0.84 : 1, maxLateSec: 0.1 });
    if (this.tooSoon('count', 30)) return;
    const semitones = Math.min(step, (7 * step) / steps);
    this.playSoft(SFX.countTick, { channel: 'result', rate: 2 ** ((down ? -semitones : semitones) / 12), maxLateSec: 0.1 });
  }

  /** The rank appears. */
  public playReveal(): void {
    if (!this.tooSoon('reveal', 1000)) this.playSoft(SFX.rankReveal, { channel: 'result' });
  }

  /** A player's projects are laid open. */
  public playProject(): void {
    if (!this.tooSoon('project', 600)) this.playSoft(SFX.project, { channel: 'result' });
  }

  public playBaloot(): void {
    this.playSoft(SFX.baloot, { channel: 'result' });
  }

  /** A short sample at the loudness set now. */
  public preview(kind: 'master' | 'effects' | 'voice' | 'social' | 'button'): void {
    this.unlock();
    if (this.tooSoon('preview', kind === 'voice' ? 900 : 200)) return;
    const options = { maxLateSec: 3 };
    if (kind === 'voice') this.previewVoice(this.seatActors[0]);
    else if (kind === 'button') this.scheduleFile(SFX.uiClick, { ...options, channel: 'button' });
    else if (kind === 'social') this.scheduleFile(EMOTE_SOUND_URLS.friendly, { ...options, channel: 'social' });
    else if (kind === 'effects') this.scheduleFile(CARD_PLAY_SOUND_URLS[0], { ...options, channel: 'card', volume: 0.6 });
    else this.scheduleFile(SFX.project, { ...options, channel: 'result' });
  }

  public vibrate(kind: keyof typeof SHAKES): void {
    if (!settings().vibration || typeof navigator === 'undefined') return;
    navigator.vibrate?.(SHAKES[kind]);
  }
}

export const soundEngine = new SoundEngine();
