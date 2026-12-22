"""Turns the green bands of the Sadu rug black, like old Sadu (safe to run twice).  python tools/art/recolor_rug.py"""
import pathlib
import numpy as np
from PIL import Image

RUG = pathlib.Path(__file__).resolve().parents[2] / 'client/public/assets/table/sadu-flat.webp'
a = np.array(Image.open(RUG).convert('RGBA')).astype(float)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
green = (np.clip((g - r) / 22, 0, 1) * (g >= b))[..., None]
light = (.3 * r + .59 * g + .11 * b)[..., None] / 72
a[..., :3] = a[..., :3] * (1 - green) + np.clip(np.array([46, 36, 29]) * light, 0, 255) * green
Image.fromarray(a.astype('uint8')).save(RUG, quality=92, method=6)
