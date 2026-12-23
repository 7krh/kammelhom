import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/cards/cardAssets', () => ({ rugReady: Promise.resolve(), picturesReady: Promise.resolve() }));

/** Just enough Web Audio to see what starts and when. */
class FakeContext {
  static last: FakeContext;
  state = 'running';
  currentTime = 0;
  destination = {};
  starts: number[] = [];
  stops = 0;
  constructor() { FakeContext.last = this; }
  resume = () => new Promise<void>(() => {}); // like a browser that waits for a touch
  decodeAudioData = async () => ({ duration: 1, sampleRate: 44100, getChannelData: () => new Float32Array(1) });
  /** The value every volume control was last told to move to. */
  gains: { value: number }[] = [];
  createGain = () => {
    const gain = {
      value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {},
      setTargetAtTime(to: number) { gain.value = to; },
    };
    this.gains.push(gain);
    return { gain, connect() {}, disconnect() {} };
  };
  createBufferSource = () => ({ playbackRate: { value: 1 }, connect() {}, disconnect() {}, stop: () => { this.stops++; }, start: (at: number) => { this.starts.push(at); } });
}

const setup = async (loadMs: number) => {
  vi.stubGlobal('window', { AudioContext: FakeContext });
  vi.stubGlobal('fetch', () => new Promise((ok) => setTimeout(() => ok({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) }), loadMs)));
  const { soundEngine } = await import('../sounds');
  const { createGameAudio } = await import('../gameAudio');
  soundEngine.unlock();
  return { soundEngine, createGameAudio, ctx: FakeContext.last };
};

describe('sound playback', () => {
  beforeEach(() => { vi.resetModules(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('drops an effect that finished loading too late, and keeps one that is only a little late', async () => {
    const slow = await setup(2000);
    slow.soundEngine.playMatchResult(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(slow.ctx.starts).toEqual([]);

    vi.resetModules();
    const quick = await setup(200);
    quick.soundEngine.playMatchResult(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(quick.ctx.starts).toHaveLength(1);
  });

  it('has the result sounds ready before they are needed', async () => {
    const { soundEngine, ctx } = await setup(300);
    await vi.advanceTimersByTimeAsync(700);
    soundEngine.playRoundResult(false, 0.4);
    expect(ctx.starts).toEqual([0.4]);
  });

  it('does not save up sounds while the phone has paused the audio', async () => {
    const { soundEngine, ctx } = await setup(10);
    await vi.advanceTimersByTimeAsync(100);
    ctx.state = 'interrupted';
    for (let i = 0; i < 5; i++) soundEngine.playCardLanding(true);
    soundEngine.playVoice(0, 'sun');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ctx.starts).toEqual([]);

    ctx.resume = async () => { ctx.state = 'running'; };
    soundEngine.playSawa();
    soundEngine.playVoice(0, 'sun');
    await vi.advanceTimersByTimeAsync(100);
    expect(ctx.starts).toHaveLength(2);
  });

  it('answers a press and a lifted card at once, and stays silent when muted or switched off', async () => {
    const { soundEngine, ctx } = await setup(10);
    await vi.advanceTimersByTimeAsync(100);
    soundEngine.playPress('main');
    soundEngine.playCardSelect();
    expect(ctx.starts).toEqual([0, 0]);

    soundEngine.muted = true;
    soundEngine.playPress('tap');
    soundEngine.muted = false;
    soundEngine.sfxEnabled = false;
    soundEngine.playCardSelect();
    await vi.advanceTimersByTimeAsync(100);
    expect(ctx.starts).toHaveLength(2);
  });

  it('moves the volume of what is playing, and 100 leaves every sound as it was', async () => {
    const { applySettings } = await import('../../settings');
    applySettings({ socialVolume: 100, buttonVolume: 100 });
    const { ctx } = await setup(10);
    expect(ctx.gains.every((g) => g.value === 1)).toBe(true);
    applySettings({ masterVolume: 50 });
    expect(ctx.gains[0].value).toBe(0.25);
  });

  it('keeps small sounds off the cards', async () => {
    const { soundEngine, ctx } = await setup(10);
    await vi.advanceTimersByTimeAsync(100);
    soundEngine.playEmote('clap');
    soundEngine.playCollect(0.2);
    expect(ctx.stops).toBe(1); // gone before the cards move

    await vi.advanceTimersByTimeAsync(1000);
    ctx.currentTime = 1; // the cards end at 1.2: each recording is 1 second here
    soundEngine.playEmote('nobody-knows-this');
    expect(ctx.starts).toEqual([0, 0.2, 1.2]);
  });

  it('reminds me of my turn only if I wait, and warns before the time is up', async () => {
    const { soundEngine, ctx } = await setup(10);
    await vi.advanceTimersByTimeAsync(100);
    soundEngine.playMyTurn();
    await vi.advanceTimersByTimeAsync(300);
    soundEngine.playCardSelect();
    await vi.advanceTimersByTimeAsync(3000);
    expect(ctx.starts).toHaveLength(1); // the lifted card only

    soundEngine.playMyTurn();
    soundEngine.armTimeLow(10_000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctx.starts).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(4100);
    expect(ctx.starts.slice(2)).toEqual([0, 2, 4]);
    const before = ctx.stops;
    soundEngine.endMyTurn();
    expect(ctx.stops - before).toBeGreaterThanOrEqual(3);
  });

  it('says a double project twice, one after the other', async () => {
    const { ctx } = await setup(10);
    const { triggerAcceptedVoiceForCallout } = await import('../gameAudio');
    const callout = { id: 'p', seat: 0 as const, text: 'سرا + سرا!', kind: 'project' as const, createdAt: 0 };
    triggerAcceptedVoiceForCallout(callout, {} as Parameters<typeof triggerAcceptedVoiceForCallout>[1]);
    await vi.advanceTimersByTimeAsync(100);
    expect(ctx.starts).toEqual([0.05, 1.1]); // each clip is 1 second here, with a 0.05 s gap
  });

  it('announces a result once, and not again to someone who joins after it', async () => {
    const { soundEngine, createGameAudio } = await setup(10);
    const result = vi.spyOn(soundEngine, 'playRoundResult').mockImplementation(() => {});
    const view = (phase: string) => ({
      roomId: 'R', phase, viewerSeat: 0, callouts: [], players: {},
      round: { roundNumber: 1, dealNumber: 1, currentTrick: [], completedTricks: [], summary: { pointsUs: 10, pointsThem: 6, outcome: 'made' } },
    }) as unknown as Parameters<ReturnType<typeof createGameAudio>['onState']>[0];

    createGameAudio().onState(view('round_over'));
    expect(result).not.toHaveBeenCalled();

    const audio = createGameAudio();
    audio.onState(view('playing'));
    audio.onState(view('round_over'));
    audio.onState(view('round_over'));
    expect(result).toHaveBeenCalledTimes(1);
  });
});
