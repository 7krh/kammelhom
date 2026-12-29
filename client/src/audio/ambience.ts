/** The loop is cut inside the file, because the encoder adds a little silence at both ends (tools/audio/ambience.py). */
const BED = { url: 'assets/audio/fire-bed.m4a', from: 0.25, to: 24.25 };
const CRACKLES = [1, 2, 3, 4, 5, 6].map((i) => `assets/audio/fire${i}.m4a`);
const BED_VOLUME = 0.4;
const CRACKLE_VOLUME = 0.35;
/** The fire comes up slowly and goes out quickly (time constants, in seconds). */
const FADE_IN_SEC = 0.7;
const FADE_OUT_SEC = 0.12;
/** Under a card, a result, قيد or a call the bed burns at half, a little before it starts until it is over. Then it comes back slowly. */
const SUNK = 0.5;
const LEAD_SEC = 0.06;
const SINK_SEC = 0.015;
const RISE_SEC = 0.6;

const KEY = 'kammelhom.ambience';
function stored(): number {
  try {
    const level = Number(localStorage.getItem(KEY));
    return level >= 0 && level <= 100 ? level : 0;
  } catch {
    return 0;
  }
}

/** What the fire needs to know about the other sounds. */
interface Host {
  isMuted(): boolean;
  /** Null before the first touch. */
  output(): AudioNode | null;
}

/**
 * A quiet fire behind the game. Off until the player asks for it, and nothing is downloaded before that.
 * It stays out of the way of cards, results, قيد and calls: the bed sinks under them, no crackle starts, and one that is heard goes out first.
 */
export class Ambience {
  /** 0 is off. Remembered on this device, like mute. */
  public level = stored();
  private watchers = new Set<() => void>();
  private files = new Map<string, Promise<AudioBuffer | null>>();
  private fire: { gain: GainNode; level: number; bed?: AudioBufferSourceNode; bedGain?: GainNode } | null = null;
  private crackle: GainNode | null = null;
  /** From when until when those sounds are heard, on the context's clock. */
  private busy: [from: number, to: number][] = [];
  private timer = 0;

  constructor(private host: Host) {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => this.update());
  }

  public setLevel(level: number): void {
    this.level = level;
    try {
      localStorage.setItem(KEY, String(level));
    } catch {
      // Private windows may refuse
    }
    this.update();
    for (const tell of this.watchers) tell();
  }

  public onLevel = (tell: () => void): (() => void) => {
    this.watchers.add(tell);
    return () => void this.watchers.delete(tell);
  };

  /** Starts, stops or changes the loudness, whatever is needed now. */
  public update(): void {
    const out = this.host.output();
    if (!out) return;
    if (!this.level || this.host.isMuted() || document.hidden) return this.stop();
    if (!this.fire) void this.start(out);
    else if (this.fire.bed && this.fire.level !== this.level) this.fadeTo(this.level, 0.05);
  }

  private fadeTo(level: number, seconds: number): void {
    const { gain } = this.fire!.gain;
    const now = this.fire!.gain.context.currentTime;
    this.fire!.level = level;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime((level / 100) ** 2, now, seconds);
  }

  private async start(out: AudioNode): Promise<void> {
    const ctx = out.context;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(out);
    const fire: typeof this.fire = { gain, level: 0 };
    this.fire = fire;
    const buffer = await this.load(ctx, BED.url);
    if (this.fire !== fire) return;
    if (!buffer) {
      this.fire = null; // the next touch tries again
      return;
    }
    const bed = this.play(buffer, BED_VOLUME);
    fire.bed = bed.source;
    fire.bedGain = bed.gain;
    this.stepBack();
    fire.bed.loop = true;
    fire.bed.loopStart = BED.from;
    fire.bed.loopEnd = BED.to;
    fire.bed.start(0, BED.from + Math.random() * (BED.to - BED.from));
    this.fadeTo(this.level, FADE_IN_SEC);
    for (const url of CRACKLES) void this.load(ctx, url);
    this.waitForCrackle();
  }

  private stop(): void {
    clearTimeout(this.timer);
    if (!this.fire) return;
    const { gain, bed } = this.fire;
    if (bed) {
      this.fadeTo(0, FADE_OUT_SEC);
      bed.stop(gain.context.currentTime + FADE_OUT_SEC * 8);
      bed.onended = () => gain.disconnect();
    } else gain.disconnect();
    this.fire = null;
  }

  private play(buffer: AudioBuffer, volume: number) {
    const { gain: out } = this.fire!;
    const source = out.context.createBufferSource();
    const gain = out.context.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    source.connect(gain).connect(out);
    return { source, gain };
  }

  /** Often two close together, then a long quiet: a real fire keeps no time. */
  private waitForCrackle(): void {
    this.timer = setTimeout(() => void this.playCrackle().then(() => this.fire && this.waitForCrackle()), 700 + Math.random() ** 2 * 7000) as unknown as number;
  }

  private async playCrackle(): Promise<void> {
    const { fire } = this;
    if (!fire) return;
    const ctx = fire.gain.context;
    const buffer = await this.load(ctx, CRACKLES[Math.floor(Math.random() * CRACKLES.length)]);
    if (!buffer || this.fire !== fire || this.busy.some(([, to]) => to > ctx.currentTime)) return;
    const { source, gain } = this.play(buffer, CRACKLE_VOLUME * (0.35 + Math.random() * 0.65));
    source.playbackRate.value = 0.85 + Math.random() * 0.3;
    source.start();
    this.crackle = gain;
  }

  /** A sound that comes first is heard from `from` to `to`. */
  public makeRoom(from: number, to: number, now: number): void {
    this.busy = [...this.busy.filter((sound) => sound[1] > now), [from, to] as [number, number]].sort((a, b) => a[0] - b[0]);
    this.stepBack();
  }

  /** Those sounds were stopped. */
  public clearRoom(): void {
    this.busy = [];
    this.stepBack();
  }

  /** Plans the bed anew. What it is doing now goes on without a jump. */
  private stepBack(): void {
    if (!this.fire?.bedGain) return;
    const { gain, context } = this.fire.bedGain;
    const now = context.currentTime;
    const before = (from: number) => Math.max(now, from - LEAD_SEC);
    gain.cancelScheduledValues(now);
    let quiet = now;
    for (const [from, to] of this.busy) {
      if (before(from) > quiet) gain.setTargetAtTime(BED_VOLUME, quiet, RISE_SEC);
      gain.setTargetAtTime(BED_VOLUME * SUNK, before(from), SINK_SEC);
      quiet = Math.max(quiet, to);
    }
    gain.setTargetAtTime(BED_VOLUME, quiet, RISE_SEC);

    if (!this.crackle || !this.busy.length) return;
    this.crackle.gain.cancelScheduledValues(now);
    this.crackle.gain.setTargetAtTime(0, before(this.busy[0][0]), 0.012);
  }

  private load(ctx: BaseAudioContext, url: string): Promise<AudioBuffer | null> {
    let file = this.files.get(url);
    if (!file) {
      file = fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(url))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => {
          this.files.delete(url);
          return null;
        });
      this.files.set(url, file);
    }
    return file;
  }
}
