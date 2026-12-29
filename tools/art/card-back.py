"""The card back, all our own drawing. python tools/art/card-back.py  ->  client/public/assets/cards/kammelhom-back.webp (468x696)
Drawn four times bigger, pressed into the paper like a letterpress print, then made smaller. Needs Pillow and numpy.
The word is the one from kammelhom-logo.svg. Shadows and paper edges are not in the picture: the game adds them."""
import math, os, re, sys
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../client/public/assets/')
W, H, K = 468, 696, 4
PAPER, INK, RED, DEEP, DARK, LIT, GOLD = '#f8ebcf', '#1d1410', '#a92f27', '#8b231d', '#5f1512', '#c4493a', '#e9b23a'

art = Image.new('RGB', (W * K, H * K), PAPER); draw = ImageDraw.Draw(art)
def poly(points, fill): draw.polygon([(x * K, y * K) for x, y in points], fill=fill)
def box(x0, y0, x1, y1, fill): draw.rectangle((round(x0 * K), round(y0 * K), round(x1 * K) - 1, round(y1 * K) - 1), fill=fill)
def diamond(cx, cy, r, fill, step=0):
    """step: woven stairs of that size, like the rug. Without it the sides are straight."""
    if not step: return poly([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill)
    n = round(r / step)
    for i in range(n): box(cx - r + i * step, cy - (i + 1) * step + step / 2, cx + r - i * step, cy + (i + 1) * step - step / 2, fill)

# Teeth all around: big enough to stay sharp in a fan, where only this strip of each card is seen
M, B = 13, 44
draw.rounded_rectangle((M * K, M * K, (W - M) * K - 1, (H - M) * K - 1), 14 * K, fill=INK)
def teeth(n, length, place):
    p, rows = length / n, 7
    for i in range(n):
        for r in range(rows):
            half = p / 2 * (rows - r) / rows; mid = (i + .5) * p; h = 32 / rows
            place(mid - half, mid + half, r * h, (r + 1) * h, PAPER)
            if r < 4: place(mid - half * .54 + 1, mid + half * .54 - 1, r * h, (r + 1) * h, RED)
top, side = W - 2 * (M + B), H - 2 * (M + B); o = M + B; e = M + 5
teeth(7, top, lambda a, b, y0, y1, c: (box(o + a, e + y0, o + b, e + y1, c), box(o + a, H - e - y1, o + b, H - e - y0, c)))
teeth(11, side, lambda a, b, y0, y1, c: (box(e + y0, o + a, e + y1, o + b, c), box(W - e - y1, o + a, W - e - y0, o + b, c)))
for x in (M + B / 2 + 1, W - M - B / 2 - 1):
    for y in (M + B / 2 + 1, H - M - B / 2 - 1):
        for r, c in ((18, GOLD), (10.5, INK), (4.5, PAPER)): diamond(x, y, r, c, 3)

# The red field, with quiet woven rings going out from the star
box(o, o, W - o, H - o, PAPER); box(o + 5, o + 5, W - o - 5, H - o - 5, RED)
field = Image.new('L', art.size, 0); fd = ImageDraw.Draw(field); fd.rectangle(((o + 5) * K, (o + 5) * K, (W - o - 5) * K - 1, (H - o - 5) * K - 1), fill=255)
clean = art.copy()
# One wide ring dyed darker with a chain of small diamonds in it, then one plain ring with a light thread on each side
for r in range(600, 100, -40):
    for q, c in ((r, LIT), (r - 2.5, RED), (r - 15, LIT), (r - 17.5, DEEP)): diamond(W / 2, H / 2, q, c, 2.5)
    mid = r - 28.5; n = round(mid / 20)
    for i in range(n):
        x, y = mid * i / n, mid * (n - i) / n
        for sx, sy in ((x, -y), (y, x), (-x, y), (-y, -x)):
            diamond(W / 2 + sx, H / 2 + sy, 5, LIT, 1.25); diamond(W / 2 + sx, H / 2 + sy, 2.5, DARK, 1.25)
art.paste(Image.composite(art, clean, field)); draw = ImageDraw.Draw(art)

# A woven diamond above and below
for y in (124, H - 124):
    for r, c in ((45, INK), (40, PAPER), (30, RED), (20, INK), (10, GOLD)): diamond(W / 2, y, r, c, 5)

# The star
def star(s, fill):
    pts = []
    for i in range(16):
        a = math.pi / 8 * i; r = 100 * s * (math.sqrt(2) if i % 2 == 0 else 1 / math.cos(math.pi / 8))
        pts.append((W / 2 + r * math.cos(a), H / 2 + r * math.sin(a)))
    poly(pts, fill)
for s, c in ((1.215, INK), (1.17, PAPER), (1.075, RED), (1.035, GOLD), (.995, INK)): star(s, c)

# The word from the logo, two-coloured edge first
def flat(d):
    """SVG path (M L H V A Z, absolute) -> polygons"""
    out, cur, at = [], [], (0, 0); t = re.findall(r'[A-Za-z]|-?\d*\.?\d+', d); i = 0; cmd = ''
    while i < len(t):
        if t[i].isalpha(): cmd = t[i]; i += 1
        if cmd == 'Z': out.append(cur); cur = []; continue
        n = {'M': 2, 'L': 2, 'H': 1, 'V': 1, 'A': 7}[cmd]; v = [float(x) for x in t[i:i + n]]; i += n
        to = (v[0], at[1]) if cmd == 'H' else (at[0], v[0]) if cmd == 'V' else (v[-2], v[-1])
        if cmd == 'A':
            r, big, sweep = v[0], v[3], v[4]; dx, dy = to[0] - at[0], to[1] - at[1]; q = math.hypot(dx, dy); r = max(r, q / 2)
            k = math.sqrt(max(0, r * r - q * q / 4)) / q * (1 if big != sweep else -1)
            cx, cy = (at[0] + to[0]) / 2 - dy * k, (at[1] + to[1]) / 2 + dx * k
            a0, a1 = math.atan2(at[1] - cy, at[0] - cx), math.atan2(to[1] - cy, to[0] - cx)
            if sweep and a1 < a0: a1 += 2 * math.pi
            if not sweep and a1 > a0: a1 -= 2 * math.pi
            cur += [(cx + r * math.cos(a0 + (a1 - a0) * j / 24), cy + r * math.sin(a0 + (a1 - a0) * j / 24)) for j in range(1, 25)]
        else: cur.append(to)
        at = to
    return out
logo = open(ROOT + 'kammelhom-logo.svg', encoding='utf8').read()
word = np.zeros((H * K, W * K), bool); S = .305
for d in re.findall(r'<path d="([^"]+)" fill="#2b221c" fill-rule="evenodd"/>', logo):
    letter = np.zeros_like(word)
    for ring in flat(d):
        m = Image.new('1', art.size); ImageDraw.Draw(m).polygon([((W / 2 + (x - 344) * S) * K, (H / 2 + (y + 52) * S) * K) for x, y in ring], fill=1); letter ^= np.asarray(m)
    word |= letter
art.paste(Image.new('RGB', art.size, '#ffe9b0'), mask=Image.fromarray(word))

# Pressed print: light inks stand up from the paper, dark ones sink in. Lamp at the upper left.
a = np.asarray(art, np.float32); tone = a.max(2)
fy, fx = np.fft.fftfreq(H * K)[:, None], np.fft.rfftfreq(W * K)[None]
blur = lambda x, r: np.fft.irfft2(np.fft.rfft2(x) * np.exp(-2 * (math.pi * r) ** 2 * (fx * fx + fy * fy)), x.shape).astype(np.float32)
high = blur(tone / 255, 1.3 * K); gy, gx = np.gradient(high); shade = (gx * .6 + gy * .8) * K * 1.15
rng = np.random.default_rng(13)
def noise(px, sd): x = blur(rng.standard_normal(tone.shape).astype(np.float32), px * K); return x / x.std() * sd
grain = noise(.7, .014) + noise(9, .018)                       # paper fibres, and ink that did not take everywhere the same
out = a * (1 + np.clip(shade, -.3, .3) + grain)[..., None]
out += np.clip(shade, 0, .3)[..., None] * 90
small = Image.fromarray(out.clip(0, 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)
small.save(ROOT + 'cards/kammelhom-back.webp', quality=int(sys.argv[1]) if len(sys.argv) > 1 else 84, method=6)
print(os.path.getsize(ROOT + 'cards/kammelhom-back.webp') // 1024, 'KB')
