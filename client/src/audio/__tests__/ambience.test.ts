import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ambience } from '../ambience';

let now = 0;
/** What each volume control was told to do, in the order they were made: the fire, its bed, then crackles. */
const gains: { to: number; at: number }[][] = [];
const sources: { looped: boolean; started: boolean; stopped: boolean }[] = [];
const ctx = {
  get currentTime() { return now; },
  decodeAudioData: async () => ({ duration: 24.5 }),
  createGain: () => {
    let plan: { to: number; at: number }[] = [];
    const mine = gains.push(plan) - 1;
    return {
      context: ctx,
      gain: {
        value: 1,
        cancelScheduledValues: (from: number) => { gains[mine] = plan = plan.filter(({ at }) => at < from); },
        setTargetAtTime: (to: number, at: number) => void plan.push({ to, at }),
      },
      connect: (next: unknown) => next,
      disconnect() {},
    };
  },
  createBufferSource: () => {
    const source = {
      looped: false, started: false, stopped: false, playbackRate: { value: 1 },
      set loop(on: boolean) { source.looped = on; },
      connect: (next: unknown) => next,
      start: () => { source.started = true; },
      stop: () => { source.stopped = true; },
    };
    sources.push(source);
    return source;
  },
};

describe('the quiet fire', () => {
  const download = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  const host = { muted: false, isMuted: () => host.muted, output: () => ({ context: ctx }) as unknown as AudioNode };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', download);
    vi.stubGlobal('document', { hidden: false, addEventListener() {} });
    download.mockClear();
    host.muted = false;
    now = 0;
    sources.length = gains.length = 0;
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('is off, and downloads nothing, until it is asked for', async () => {
    const fire = new Ambience(host);
    fire.update();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fire.level).toBe(0);
    expect(download).not.toHaveBeenCalled();
  });

  it('burns once, and goes out with mute, with zero and when the page is hidden', async () => {
    const fire = new Ambience(host);
    for (const [off, on] of [
      [() => { host.muted = true; }, () => { host.muted = false; }],
      [() => fire.setLevel(0), () => fire.setLevel(70)],
      [() => { (document as { hidden: boolean }).hidden = true; }, () => { (document as { hidden: boolean }).hidden = false; }],
    ]) {
      fire.setLevel(70);
      fire.update();
      await vi.advanceTimersByTimeAsync(10);
      const burning = () => sources.filter((s) => s.looped && s.started && !s.stopped).length;
      expect(burning()).toBe(1);
      off();
      fire.update();
      expect(burning()).toBe(0);
      on();
    }
  });

  it('never crackles over a card or a result, and puts out a crackle that is heard', async () => {
    const fire = new Ambience(host);
    fire.setLevel(70);
    fire.makeRoom(0, 1, now);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sources).toHaveLength(1); // the bed only

    now = 1;
    while (sources.length < 2) await vi.advanceTimersByTimeAsync(500);
    fire.makeRoom(3, 5, now); // a result that comes later
    fire.makeRoom(1.2, 1.5, now); // and a card before it
    expect(gains[2]).toEqual([{ to: 0, at: expect.closeTo(1.14) }]);
  });

  it('burns at half from just before a sound until the last one is over', async () => {
    const fire = new Ambience(host);
    fire.setLevel(70);
    await vi.advanceTimersByTimeAsync(10);
    now = 1;
    fire.makeRoom(2, 2.5, now);
    fire.makeRoom(2.3, 3, now); // runs into the first: no rise between them
    fire.makeRoom(4, 6, now);
    const rises = () => gains[1].filter(({ to }) => to === 0.4).map(({ at }) => at);
    const sinks = () => gains[1].filter(({ to }) => to === 0.2).map(({ at }) => at);
    expect(sinks()).toEqual([1.94, 2.24, 3.94].map((at) => expect.closeTo(at)));
    expect(rises()).toEqual([0, 1, 3, 6]);

    now = 4.5;
    fire.clearRoom(); // stopped half way
    expect(rises().at(-1)).toBe(4.5);
  });
});
