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
const sfx = (name: string) => `/assets/audio/${name}.wav`;

export const SFX = {
  cardPick: sfx('card-pick'),
  uiClick: sfx('ui-click'),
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
  private activeNodes = new Set<AudioBufferSourceNode>();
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
  /** Voices wait for each other: two people never talk at once. */
  private voiceQueue: Promise<void> = Promise.resolve();
  private voiceBusyUntil = 0;
  /** Sound lab: told about every sound as it is scheduled (seconds from now, and its length). */
  public onPlay: ((url: string, inSec: number, durationSec: number) => void) | null = null;

  /** Locks one consistent named actor per seat for the ENTIRE match. */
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
    this.scheduleFile(getVoiceClipUrl(actor, 'sun'), { volume: 0.92, channel: 'voice' });
  }

  public getSeatActor(seat: Seat): VoiceActorId {
    return this.seatActors[seat];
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
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      const coreSfx = [
        ...CARD_PLAY_SOUND_URLS,
        ...DEAL_SOUND_URLS,
        ...COLLECT_SOUND_URLS,
        SFX.floorFlip,
        SFX.uiClick,
        SFX.chatPing,
        SFX.cardPick,
        SFX.sawa,
      ];
      for (const url of coreSfx) {
        void this.loadBuffer(url);
      }
    }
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
    if (this.muted || !this.unlocked || !this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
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

    const promise = fetch(url)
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
    this.activeNodes.add(src);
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
    const start = (buf: AudioBuffer) => {
      this.startDecodedBuffer(buf, targetTime, volume, options?.maxDurationSec, options?.rate);
      this.onPlay?.(url, Math.max(0, targetTime - ctx.currentTime), buf.duration);
    };
    if (cached) {
      start(cached);
      return;
    }

    void this.loadBuffer(url).then((buf) => {
      if (!buf || gen !== this.sequenceGeneration) return;
      start(buf);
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

    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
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
  public playCollect(): void {
    this.scheduleFile(this.pickCollect(), humanise(0.5));
  }


  /** Picking an evidence card in the Qayd inspection. */
  public playCatchCardClick(): void {
    this.scheduleFile(SFX.cardPick, { volume: 0.35 });
  }

  /** Generic UI click. */
  public playUiClick(): void {
    this.scheduleFile(SFX.uiClick, { volume: 0.28 });
  }

  /** Plays the seat's locked named actor clip (strictly after server acceptance). */
  public playVoice(seat: Seat, clip: VoiceClipName, delaySec = 0): void {
    if (!this.voiceEnabled) return;
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const url = getVoiceClipUrl(this.seatActors[seat], clip);
    const gen = this.sequenceGeneration;
    const wanted = ctx.currentTime + delaySec;
    this.voiceQueue = this.voiceQueue.then(async () => {
      const buf = await this.loadBuffer(url);
      if (!buf || gen !== this.sequenceGeneration || this.muted) return;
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
