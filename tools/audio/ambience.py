"""The quiet fire behind the game, cut from the CC0 recordings in tools/audio/packs.
   python tools/audio/ambience.py [ffmpeg]   ->  client/public/assets/audio/fire-bed.m4a, fire1..6.m4a
The bed has no crackle of its own: the game plays those (fire1..6) only while no card is landing."""
import os, subprocess, sys, tempfile
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

FF = sys.argv[1] if len(sys.argv) > 1 else 'ffmpeg'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../client/public/assets/audio')
RATE, LOOP, EDGE = 44100, 24, 0.25  # EDGE is played by nobody: it hides what the encoder adds at both ends
rng = np.random.default_rng(64)

def load(name):
    raw = subprocess.run([FF, '-v', 'error', '-i', f'{HERE}/packs/casino/{name}.ogg', '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, '<f4').astype(float)

def band(d, low, high, order=2):
    return sosfilt(butter(order, [low, high], 'bandpass', fs=RATE, output='sos'), d)

def at_speed(d, speed):
    return np.interp(np.arange(0, len(d) - 1, speed), np.arange(len(d)), d)

rms = lambda d: np.sqrt(np.mean(d ** 2))
db = lambda x: 10 ** (x / 20)

def cloud(sources, speed, seconds, overlap):
    """Short pieces of paper sliding, laid over each other until no single one is heard. Runs round without a seam."""
    n, out = LOOP * RATE, np.zeros(LOOP * RATE)
    size = int(seconds * RATE)
    for start in np.arange(0, n, size / overlap):
        d = sources[rng.integers(len(sources))]
        s = speed * rng.uniform(0.85, 1.18)
        need = int(size * s) + 2
        a = rng.integers(max(1, len(d) - need))
        piece = at_speed(d[a:a + need], s)[:size]
        piece = piece * np.hanning(len(piece)) / (rms(piece) + 1e-4) * rng.choice([-1, 1])
        out[(int(start + rng.uniform(0, size)) + np.arange(len(piece))) % n] += piece
    return out / rms(out)

def round_band(d, low, high):
    """Filtered twice round, so the end meets the beginning."""
    return band(np.concatenate([d, d]), low, high)[len(d):]

def drift(periods, depth):
    """Slow breathing in whole turns per loop."""
    t = np.arange(LOOP * RATE) / (LOOP * RATE)
    return db(depth * sum(np.sin(2 * np.pi * (k * t + rng.uniform())) for k in periods) / len(periods) ** 0.5)

slides = [band(load(n), 150, 12000) for n in ('card-slide-1', 'card-slide-4', 'card-shove-1', 'card-shove-3', 'card-shuffle')]

def bed():
    glow = round_band(cloud(slides, 0.3, 0.5, 10), 120, 520) * drift((2, 5, 9), 1.8)
    air = round_band(cloud(slides, 0.55, 0.35, 10), 450, 1900) * drift((3, 4, 11), 2.2)
    hiss = round_band(cloud(slides, 1.0, 0.12, 10), 2200, 6000) * drift((5, 7, 13, 31), 2.0)
    mix = glow / rms(glow) + db(-5) * air / rms(air) + db(-15) * hiss / rms(hiss)
    # Even it out over a fifth of a second: nothing in it may stand up and be noticed
    k = int(0.1 * RATE); w = np.hanning(2 * k + 1); w /= w.sum()
    env = np.sqrt(fftconvolve(np.concatenate([mix[-k:], mix, mix[:k]]) ** 2, w, 'valid'))
    return mix * (env / rms(mix)) ** -0.8

woods = [load(n) for n in ('die-throw-1', 'die-throw-2', 'die-throw-3', 'die-throw-4', 'dice-throw-1', 'dice-throw-2')]

def tick(bright):
    """One split of the wood: the first few milliseconds of a wooden die landing."""
    d = woods[rng.integers(len(woods))]
    k = np.abs(d).argmax()
    ms = rng.uniform(5, 16)
    t = np.arange(int(ms * 4 / 1000 * RATE))
    piece = np.resize(at_speed(d[max(0, k - 30):k + 4000], rng.uniform(1.5, 2.9) * bright), len(t))
    return piece / np.abs(piece).max() * np.exp(-t / (ms / 1000 * RATE)) * np.minimum(1, t / 12)

def crackle(count, spread, bright, log=0.0):
    out = np.zeros(int(1.1 * RATE))
    # Most splits are small, a few are big, and they thin out like a real one
    when = np.sort(rng.exponential(spread, count)); when -= when[0]
    size = rng.pareto(2.2, count) + 0.25; size = np.minimum(size / size.max(), 1)
    for w, s in zip(when, size):
        i = int((0.012 + min(w, 0.75)) * RATE); p = tick(bright) * s
        out[i:i + len(p)] += p[:len(out) - i]
    if log:  # the wood under it gives way
        p = band(at_speed(woods[1], 0.55), 90, 700); p = p / np.abs(p).max() * log
        out[600:600 + len(p)] += p[:len(out) - 600]
    out = band(out, 260, 5200)
    tail = rng.standard_normal(int(0.16 * RATE)) * np.exp(-np.arange(int(0.16 * RATE)) / (0.035 * RATE))
    far = band(fftconvolve(out, tail)[:len(out)], 300, 2600)
    out = out + far * 0.5 * rms(out) / rms(far)
    top = np.abs(out).max() * 0.35
    out = np.tanh(out / top) * top  # heard from across the rug, not beside the ear
    loud = np.sqrt(np.convolve(out ** 2, np.ones(1764) / 1764).max())
    end = np.nonzero(np.abs(out) > np.abs(out).max() * 0.004)[0][-1]
    out = out[:end + 1]; out[-220:] *= np.linspace(1, 0, 220)
    return out * min(db(-20) / loud, 0.7 / np.abs(out).max())

def save(name, d, bitrate):
    with tempfile.TemporaryDirectory() as tmp:
        raw = os.path.join(tmp, 'a.raw'); d.astype('<f4').tofile(raw)
        ch = '2' if d.ndim == 2 else '1'
        subprocess.run([FF, '-y', '-v', 'error', '-f', 'f32le', '-ar', str(RATE), '-ac', ch, '-i', raw, '-c:a', 'aac', '-b:a', bitrate, '-map_metadata', '-1', os.path.join(OUT, name)], check=True)
    print(name, f'{len(d) / RATE:.2f}s', f'{os.path.getsize(os.path.join(OUT, name)) / 1024:.0f} KB')

if __name__ == '__main__':
    shared, left, right = bed(), bed(), bed()
    both = np.stack([shared + 0.6 * left, shared + 0.6 * right], 1)
    both *= db(-26) / rms(both)
    e = int(EDGE * RATE)
    save('fire-bed.m4a', np.concatenate([both[-e:], both, both[:e]]), '48k')
    for i, (count, spread, bright, log) in enumerate([(3, 0.10, 1.0, 0), (6, 0.12, 1.1, 0), (2, 0.16, 0.8, 0), (9, 0.14, 1.2, 0), (4, 0.2, 0.9, 0.35), (5, 0.07, 1.0, 0)], 1):
        save(f'fire{i}.m4a', crackle(count, spread, bright, log), '64k')
