"""Synthesises every Kammelhom sound effect from scratch.  python tools/audio/make_sfx.py"""
import pathlib, wave
import numpy as np

SR = 32000
OUT = pathlib.Path(__file__).resolve().parents[2] / 'client/public/assets/audio'
rng = np.random.default_rng(1448)
# Hijaz-flavoured scale on D: D Eb F# G A Bb C D
N = dict(D3=146.83, A3=220.0, D4=293.66, Eb4=311.13, Fs4=369.99, G4=392.0, A4=440.0, Bb4=466.16,
         C5=523.25, D5=587.33, Eb5=622.25, Fs5=739.99, G5=783.99, A5=880.0, D6=1174.66)

def t(d): return np.arange(int(SR * d)) / SR

def pluck(f, d=.7, bright=.5):
    """Oud-like string (Karplus-Strong)."""
    p = int(SR / f); buf = rng.uniform(-1, 1, p); out = np.empty(int(SR * d))
    k = .5 + .49 * bright
    for i in range(len(out)):
        out[i] = buf[i % p]
        buf[i % p] = .996 * (k * buf[i % p] + (1 - k) * buf[(i + 1) % p])
    return out * np.minimum(1, (d - t(d)) / .06)

def bell(f, d=.5):
    x = t(d); return sum(a * np.sin(2 * np.pi * f * m * x) * np.exp(-x * k) for m, a, k in ((1, 1, 7), (2.01, .35, 11), (3.9, .12, 20)))

def drum(f=95, d=.35):
    x = t(d); return np.sin(2 * np.pi * (f * x + 14 * (1 - np.exp(-x * 30)) / 6)) * np.exp(-x * 13) + .25 * noise(d, 900, 3500) * np.exp(-x * 60)

def noise(d, lo, hi):
    n = int(SR * d); s = np.fft.rfft(rng.standard_normal(n)); f = np.fft.rfftfreq(n, 1 / SR)
    s *= np.exp(-((np.log2(np.maximum(f, 1)) - np.log2(np.sqrt(lo * hi))) / (np.log2(hi / lo) / 2)) ** 2)
    y = np.fft.irfft(s, n); return y / np.abs(y).max()

def mix(*parts):
    L = max(int(at * SR) + len(y) for at, y, _ in parts); out = np.zeros(L)
    for at, y, g in parts: i = int(at * SR); out[i:i + len(y)] += y * g
    return out

def tune(notes, step, d=.7, g=.8, bright=.5): return [(i * step, pluck(N[n], d, bright), g) for i, n in enumerate(notes)]

def save(name, y, peak=.8):
    y = y / np.abs(y).max() * peak; e = int(SR * .004); y[-e:] *= np.linspace(1, 0, e)
    with wave.open(str(OUT / f'{name}.wav'), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((y * 32767).astype('<i2').tobytes())

def card(i):
    d = .13; x = t(d); lo = 1100 + 170 * i
    slide = noise(d, lo, lo * 3.2) * np.exp(-((x - .022) / .02) ** 2)
    tap = noise(d, 260 + 25 * i, 1500) * np.exp(-np.maximum(0, x - .04) * 95) * (x > .04)
    return .45 * slide + tap

for i in range(6): save(f'card{i + 1}', card(i), .7)
x = t(.09); save('card-lift', noise(.09, 1800, 6000) * np.exp(-((x - .03) / .02) ** 2), .3)
save('card-pick', mix((0, card(2), .7), (.02, bell(N['A5'], .12), .25)), .6)
x = t(.05); save('ui-click', np.sin(2 * np.pi * 620 * x) * np.exp(-x * 90) + .3 * noise(.05, 1500, 5000) * np.exp(-x * 160), .55)
save('chat-ping', mix((0, bell(N['D5'], .3), .7), (.08, bell(N['A5'], .4), .6)), .6)
save('your-turn', mix((0, pluck(N['A4'], .4), .7), (.1, pluck(N['D5'], .6), .9)), .7)
save('round-win', mix(*tune(['D4', 'Fs4', 'A4', 'D5'], .11), (0, drum(), .6), (.33, drum(), .7)))
save('round-lose', mix(*tune(['A4', 'G4', 'Eb4', 'D4'], .16, .8, .8, .25), (0, drum(70), .4)), .7)
save('match-win', mix(*tune(['D4', 'Fs4', 'G4', 'A4', 'D5', 'C5', 'D5', 'Fs5', 'A5'], .13, .9), *[(b * .26, drum(), .7) for b in range(5)], (1.04, bell(N['D6'], 1.0), .3)))
save('match-lose', mix(*tune(['D5', 'Bb4', 'A4', 'G4', 'Eb4', 'D4', 'D3'], .2, 1.0, .8, .2), (1.2, drum(60, .6), .6)), .7)
save('kaboot', mix(*[(i * .07, drum(90 + i * 8, .25), .5 + i * .06) for i in range(6)], (.45, drum(65, .6), 1.1), *[(.45, pluck(N[n], 1.1), .6) for n in ('D4', 'Fs4', 'A4', 'D5')], (.6, bell(N['D6'], .9), .3)))
save('kaboot-lose', mix((0, drum(60, .7), 1), *[(.05 + i * .15, pluck(N[n], .9, .15), .7) for i, n in enumerate(('Bb4', 'A4', 'Eb4', 'D3'))]), .75)
save('bid-qahwa', mix((0, bell(N['A5'], .35), .5), (.1, bell(N['Fs5'], .35), .5), (.2, drum(), .9), *[(.25, pluck(N[n], .9), .6) for n in ('D4', 'A4', 'D5')]))
save('sawa', mix(*[(i * .045, card(i % 6), .6) for i in range(4)], (.2, pluck(N['D5'], .6), .7), (.3, pluck(N['A5'], .7), .6)))
save('qayd-open', mix((0, drum(80, .4), .9), (.14, pluck(N['Eb4'], .7, .3), .7)), .65)
save('qayd-win', mix((0, drum(), .8), *tune(['A4', 'D5', 'Fs5'], .1, .7)))
save('qayd-fail', mix((0, drum(65, .4), .8), *tune(['Eb4', 'D4'], .18, .7, .9, .15)), .7)
save('rank-up', mix(*[(i * .08, bell(N[n], .5), .6) for i, n in enumerate(('D5', 'Fs5', 'A5', 'D6'))]), .65)
save('rank-down', mix(*[(i * .12, bell(N[n], .5), .6) for i, n in enumerate(('A4', 'G4', 'D4'))]), .55)
