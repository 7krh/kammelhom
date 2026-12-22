"""Draws the Kammelhom glow effects from maths, no source images.  python tools/art/make_fx.py"""
import pathlib
import numpy as np
from PIL import Image

OUT = pathlib.Path(__file__).resolve().parents[2] / 'client/public/assets/fx'
S = 512
y, x = np.mgrid[-1:1:S * 1j, -1:1:S * 1j]
r, a = np.hypot(x, y), np.arctan2(y, x)

def save(name, alpha, core=(255, 246, 214), edge=(232, 172, 52)):
    alpha = np.clip(alpha, 0, 1)
    rgb = np.array(edge) + (np.array(core) - np.array(edge)) * (alpha ** .8)[..., None]
    Image.fromarray(np.dstack([rgb, alpha * 255]).astype('uint8'), 'RGBA').save(OUT / f'{name}.webp', quality=88, method=6)

fade = np.clip(1 - r, 0, 1)
# eight-point star, the shape used in Najdi doors
star = np.minimum(np.abs(x) + np.abs(y), np.maximum(np.abs(x), np.abs(y)) * 1.414)
save('star-glow', np.clip((.42 - star) * 14, 0, 1) * .95 + np.exp(-(star / .42) ** 2 * 2.2) * .45 * (fade > 0) * np.minimum(1, fade * 4))
save('halo-shine', fade ** 1.4 * (.25 + .75 * np.clip(np.cos(a * 8), 0, 1) ** 3) * np.clip(r * 5, 0, 1))
save('win-burst', fade ** 1.1 * ((np.cos(a * 16) > .15) * .55 + .12) + np.exp(-(r / .22) ** 2) * .6)
card = np.maximum(np.abs(x) / .62, np.abs(y) / .8)
save('card-glow', np.where(card < 1, 1, np.exp(-((card - 1) / .11) ** 2)) * .85 * np.clip(fade * 6 + (card < 1.1), 0, 1) * np.clip((1 - np.maximum(np.abs(x), np.abs(y))) * 12, 0, 1))
