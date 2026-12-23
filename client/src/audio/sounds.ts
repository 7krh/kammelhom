import type { Seat, SeatPlayer } from '@kammelhom/engine';
import { FLIGHT_MS, LANDING_AT } from '../animations/cardMotion';
import {
  BALOOT_VOICE_ACTORS,
  VoiceActorId,
  VoiceClipName,
  assignMatchVoiceActors,
  getVoiceClipUrl,
} from './voiceActors';

/** Effects are chosen and rendered with `npm run sounds` (client/src/dev/SoundLab.tsx). */
const sfx = (name: string) => `assets/audio/${name}.wav`;

export const SFX = {
  cardPick: sfx('card-pick'),
  uiClick: sfx('ui-click'),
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
  qahwa: sfx('bid-qahwa'),
  sawa: sfx('sawa'),
  floorFlip: sfx('floor-flip'),
  qaydOpen: sfx('qayd-open'),
  qaydWin: sfx('qayd-win'),
  qaydFail: sfx('qayd-fail'),
  rankUp: sfx('rank-up'),
  rankDown: sfx('rank-down'),
} as const;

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
  private activeNodes = new Map<AudioBufferSourceNode, GainNode>();
  private scheduledTimers = new Set<number>();
  private sequenceGeneration = 0;
  private seatActors: Record<Seat, VoiceActorId> = assignMatchVoiceActors('init');
  private activeMatchSeed = '';
  public muted = false;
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
      }
    }
    void this.running();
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
      // Then the rest, so a result is ready before the first round ends.
      void Promise.all(coreSfx.map((url) => this.loadBuffer(url))).then(() => {
        for (const url of Object.values(SFX)) void this.loadBuffer(url);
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
    maxDurationSec?: number,
    rate = 1
  ): number {
    if (this.muted || !this.ctx) return 0;
    const now = this.ctx.currentTime;
    const startAt = Math.max(now, targetTime);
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
    gain.connect(this.ctx.destination);
    this.activeNodes.set(src, gain);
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
    options?: {
      delaySec?: number;
      volume?: number;
      maxDurationSec?: number;
      channel?: 'sfx' | 'voice';
      rate?: number;
      maxLateSec?: number;
    }
  ): void {
    const channel = options?.channel ?? 'sfx';
    if (channel === 'sfx' && !this.sfxEnabled) return;
    if (channel === 'voice' && !this.voiceEnabled) return;
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const gen = this.sequenceGeneration;
    const delaySec = Math.max(0, options?.delaySec ?? 0);
    const volume = Math.max(0, Math.min(1, options?.volume ?? 0.85));
    const targetTime = ctx.currentTime + delaySec;

    const cached = this.bufferCache.get(url);
    const start = (buf: AudioBuffer, at: number) => {
      this.startDecodedBuffer(buf, at, volume, options?.maxDurationSec, options?.rate);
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

  /** Cancels all active/scheduled audio nodes, timers, and pending async voice chains. */
  public cancelAll(): void {
    this.sequenceGeneration += 1;
    this.voiceBusyUntil = 0;
    for (const id of this.scheduledTimers) {
      window.clearTimeout(id);
    }
    this.scheduledTimers.clear();

    // A very short fade: cutting a sound dead is heard as a click.
    const now = this.ctx?.currentTime ?? 0;
    for (const [node, gain] of this.activeNodes) {
      try {
        const volume = gain.gain.value;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(volume, now);
        gain.gain.linearRampToValueAtTime(0, now + FADE_SEC);
        node.stop(now + FADE_SEC);
      } catch {
        // ignore stopped nodes
      }
    }
    this.activeNodes.clear();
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
    this.scheduleFile(url, { delaySec, ...humanise(0.6, rng) });
    return url;
  }

  /** One slide per packet leaving the deck, in step with the animation. */
  public playDeal(packetsMs: readonly number[]): void {
    for (const ms of packetsMs) {
      this.scheduleFile(this.pickDeal(), { delaySec: ms / 1000, ...humanise(0.4) });
    }
  }

  /** The floor card turning over. */
  public playFloorFlip(): void {
    this.scheduleFile(SFX.floorFlip, { volume: 0.45 });
  }

  /** A finished trick being gathered and pulled to its winner. */
  public playCollect(delaySec = 0): void {
    this.scheduleFile(this.pickCollect(), { ...humanise(0.5), delaySec });
  }


  /** Picking an evidence card in the Qayd inspection. */
  public playCatchCardClick(): void {
    this.scheduleFile(SFX.cardPick, { volume: 0.35 });
  }

  /** A pressed button, never exactly the same twice. */
  public playPress(sound: PressSound): void {
    this.scheduleFile(PRESS_SOUND_URLS[sound], { ...humanise(0.32), rate: 0.97 + Math.random() * 0.06, maxLateSec: 0.15 });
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
      this.voiceBusyUntil = this.startDecodedBuffer(buf, at, 0.92);
      this.onPlay?.(url, at - ctx.currentTime, buf.duration);
    });
  }

  /** Qahwa bid. */
  public playQahwa(): void {
    this.scheduleFile(SFX.qahwa, { volume: 0.85 });
  }

  /** Sawa reveal. */
  public playSawa(): void {
    this.scheduleFile(SFX.sawa, { volume: 0.5 });
  }

  /** A card is lifted in the hand: quieter than one played on the table. */
  public playCardSelect(): void {
    this.scheduleFile(this.pickSelect(), { ...humanise(0.45), maxLateSec: 0.15 });
  }

  /** The Qayd inspection opened. */
  public playCatchBoardOpen(): void {
    this.scheduleFile(SFX.qaydOpen, {
      volume: 0.52,
      maxDurationSec: 1.2,
    });
  }

  /** Qayd verdict. */
  public playQaydVerdict(valid: boolean): void {
    this.scheduleFile(valid ? SFX.qaydWin : SFX.qaydFail, {
      volume: 0.6,
    });
  }

  /** Round over. */
  public playRoundResult(won: boolean, delaySec = 0): void {
    this.scheduleFile(won ? SFX.roundWin : SFX.roundLose, {
      delaySec,
      volume: 0.6,
    });
  }

  /** Kaboot. */
  public playKaboot(won: boolean, delaySec = 0): void {
    this.scheduleFile(won ? SFX.kabootWin : SFX.kabootLose, {
      delaySec,
      volume: 0.65,
    });
  }

  /** Match over. */
  public playMatchResult(won: boolean): void {
    this.scheduleFile(won ? SFX.matchWin : SFX.matchLose, {
      volume: 0.65,
    });
  }

  /** Rank went up or down. */
  public playRankChange(up: boolean): void {
    this.scheduleFile(up ? SFX.rankUp : SFX.rankDown, {
      volume: 0.8,
    });
  }

  /** New chat message. */
  public playChatPing(): void {
    this.scheduleFile(SFX.chatPing, { volume: 0.45 });
  }

}

export const soundEngine = new SoundEngine();
