import type { Recipe } from './soundSlots';

export const RATE = 44100;
const sources = new Map<string, Promise<AudioBuffer>>();

function load(file: string): Promise<AudioBuffer> {
  let hit = sources.get(file);
  if (!hit) {
    hit = fetch(`/lab-audio/pack/${file}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`Missing ${file}`))))
      .then((b) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(b));
    sources.set(file, hit);
  }
  return hit;
}

/** Where the hardest hit in a recording is, in seconds. */
function hitTime(buf: AudioBuffer): number {
  const d = buf.getChannelData(0);
  let at = 0;
  for (let i = 1; i < d.length; i++) if (Math.abs(d[i]) > Math.abs(d[at])) at = i;
  return at / buf.sampleRate;
}

/** Rounds the spike of a hit and lifts the quiet slide before it, as a hand hears it from above the table. */
function soften(d: Float32Array): void {
  const w = Math.round(RATE * 0.004);
  const env = new Float32Array(d.length);
  let sum = 0;
  for (let i = 0; i < d.length + w; i++) {
    if (i < d.length) sum += d[i] * d[i];
    if (i >= 2 * w) sum -= d[i - 2 * w] * d[i - 2 * w];
    if (i >= w) env[i - w] = Math.sqrt(Math.max(0, sum) / (2 * w));
  }
  const top = Math.max(...env);
  if (!top) return;
  for (let i = 0; i < d.length; i++) d[i] *= Math.pow(Math.max(env[i] / top, 0.03), -0.4);
}

/** Mixes a recipe, trims the silence before it so it lands on time, and evens out the loudness. */
export async function renderRecipe(recipe: Recipe, level = 0.2): Promise<Float32Array<ArrayBuffer>> {
  const bufs = await Promise.all(recipe.map(([file]) => load(file)));
  const length = Math.max(...recipe.map(([, at, speed], i) => at + bufs[i].duration / speed)) + 0.05;
  const ctx = new OfflineAudioContext(1, Math.ceil(length * RATE), RATE);
  recipe.forEach(([, at, speed, volume, crop, tone], i) => {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = bufs[i];
    src.playbackRate.value = speed;
    gain.gain.value = volume;
    let out: AudioNode = src;
    if (tone) {
      // Take the microphone thump and the harsh top out, leaving paper.
      for (const [type, hz] of [['highpass', tone[0]], ['highpass', tone[0]], ['lowpass', tone[1]]] as const) {
        if (!hz) continue;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = hz;
        out = out.connect(f);
      }
    }
    out.connect(gain).connect(ctx.destination);
    if (!crop) return src.start(at);
    // Keep one hit only: cut the rustle before it and fade out before any second tick.
    const from = Math.max(0, hitTime(bufs[i]) - crop[0] / 1000);
    const seconds = (crop[0] + crop[1]) / 1000;
    const end = at + seconds / speed;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.004);
    gain.gain.setValueAtTime(volume, at + (crop[0] + crop[1] * 0.25) / 1000 / speed);
    gain.gain.linearRampToValueAtTime(0, end);
    src.start(at, from, seconds);
  });
  const d = (await ctx.startRendering()).getChannelData(0);
  if (recipe[0][5]?.[0]) soften(d);

  // Loudness of the strongest 40 ms, which is what the ear judges a card hit by.
  const win = Math.round(RATE * 0.04);
  let sum = 0, loudest = 0, peak = 0;
  for (let i = 0; i < d.length; i++) {
    sum += d[i] * d[i] - (i >= win ? d[i - win] * d[i - win] : 0);
    loudest = Math.max(loudest, sum);
    peak = Math.max(peak, Math.abs(d[i]));
  }
  if (!peak) throw new Error('Silent sound');
  let from = 0, to = d.length;
  while (Math.abs(d[from]) < peak * 0.05) from++;
  while (Math.abs(d[to - 1]) < peak * 0.004) to--;
  from = Math.max(0, from - 88);

  // Volume only, never past the peak: no distortion.
  const boost = Math.min(level / Math.sqrt(loudest / win), 0.92 / peak);
  const out = d.slice(from, to);
  const n = out.length;
  for (let i = 0; i < n; i++) {
    out[i] *= boost * Math.min(1, i / 44, (n - i) / 220);
  }
  return out;
}

export function toWav(samples: Float32Array): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return v.buffer as ArrayBuffer;
}
