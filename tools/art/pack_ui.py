"""draw <dir>: paints the flat rug textures.  pack <dir>: crops renders into client/public/assets."""
import sys
import numpy as np
from PIL import Image, ImageDraw

CMD, D = sys.argv[1], sys.argv[2].rstrip('/') + '/'
UI, TABLE, CARDS = ('client/public/assets/' + p for p in ('ui/', 'table/', 'cards/'))

if CMD == 'draw':
    W, H = 2400, 2064
    CREAM, RED, DEEP, TEAL, GOLD, INK, CORAL = '#e2cfa2', '#9d2a24', '#7c1d1b', '#24564d', '#d4973a', '#2a1512', '#d9604c'
    im = Image.new('RGB', (W, H), CREAM); d = ImageDraw.Draw(im)

    def diamond(cx, cy, rx, ry, c): d.polygon([(cx-rx, cy), (cx, cy-ry), (cx+rx, cy), (cx, cy+ry)], fill=c)

    def motif(cx, cy, s=1.0):
        for r, c in [(74, DEEP), (56, CREAM), (44, RED), (26, GOLD), (12, INK)]:
            diamond(cx, cy, r*s, r*s, c)

    B = 210
    d.rectangle([14, 14, W-15, H-15], outline=DEEP, width=12)
    d.rectangle([34, 34, W-35, H-35], outline=GOLD, width=6)
    nx, ny = 11, 9
    xs = [B/2 + i*(W-B)/nx for i in range(nx+1)]; ys = [B/2 + i*(H-B)/ny for i in range(ny+1)]
    for x in xs:
        motif(x, B/2); motif(x, H-B/2)
    for y in ys[1:-1]:
        motif(B/2, y); motif(W-B/2, y)
    for a, b in zip(xs, xs[1:]):
        for y in (B/2, H-B/2):
            for s in (-1, 1): diamond((a+b)/2, y+s*34, 15, 22, RED)
            diamond((a+b)/2, y, 11, 11, TEAL)
    for a, b in zip(ys, ys[1:]):
        for x in (B/2, W-B/2):
            for s in (-1, 1): diamond(x+s*34, (a+b)/2, 22, 15, RED)
            diamond(x, (a+b)/2, 11, 11, TEAL)
    d.rectangle([B-8, B-8, W-B+8, H-B+8], fill=INK); d.rectangle([B+16, B+16, W-B-16, H-B-16], fill=GOLD)
    x0, x1, y0, y1 = B+26, W-B-26, B+26, H-B-26
    d.rectangle([x0, y0, x1, y1], fill=RED)
    field = Image.new('RGB', (x1-x0, y1-y0), RED); d = ImageDraw.Draw(field); FW, FH = field.size
    bands = 4; step = FH/bands
    for k in range(bands):
        top = k*step + step*.14; h = step*.36
        d.rectangle([0, top-20, FW, top+h+20], fill=INK); d.rectangle([0, top-12, FW, top+h+12], fill=GOLD)
        d.rectangle([0, top, FW, top+h], fill=TEAL)
        n = 12; w = FW/n
        for i in range(n):
            for q, c in [(1, GOLD), (.66, DEEP), (.34, CREAM)]:
                cx = (i+.5)*w; d.polygon([(cx-w/2*q, top+h), (cx, top+h-h*.94*q), (cx+w/2*q, top+h)], fill=c)
        mid = top + h + step*.33
        d.rectangle([0, mid-34, FW, mid-26], fill=CORAL); d.rectangle([0, mid+26, FW, mid+34], fill=CORAL)
        for i in range(40): diamond((i+.5)*FW/40, mid, 15, 17, CREAM if i % 2 else GOLD)
    im.paste(field, (x0, y0))
    a = np.asarray(im).astype(np.float32); rng = np.random.default_rng(3)
    yy, xx = np.mgrid[0:H, 0:W]
    weave = .5 + .5*np.sin(xx*2*np.pi/8 + np.pi*((yy//6) % 2)) * np.abs(np.sin(yy*np.pi/6))
    tone = np.repeat(rng.normal(1, .035, (H//6+1, 1)), 6, 0)[:H] * rng.normal(1, .03, (H, W))
    a *= (tone * (.84 + .2*weave))[..., None]
    Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(D+'rug-flat.png')
    Image.fromarray((weave*255).astype(np.uint8)).save(D+'rug-height.png')
else:
    def crop_pair(stem, width):
        up, down = Image.open(D+stem+'-up.png'), Image.open(D+stem+'-down.png')
        box = up.getchannel('A').point(lambda v: 255*(v > 8)).getbbox()
        for im, s in ((up, 'up'), (down, 'down')):
            c = im.crop(box); c = c.resize((width, round(width*c.height/c.width)), Image.LANCZOS)
            c.save(f'{UI}{stem}-{s}.webp', quality=90, method=6); print(stem, s, c.size)
    for n in ('silver', 'dark', 'gold', 'emerald', 'green'): crop_pair('btn-'+n, 360)
    crop_pair('round-silver', 200)
    for src, dst, w in (('plate', UI+'plate.webp', 420), ('chip', CARDS+'dealer-chip.webp', 128)):
        im = Image.open(D+src+'.png'); im = im.crop(im.getchannel('A').point(lambda v: 255*(v > 8)).getbbox())
        im.resize((w, round(w*im.height/im.width)), Image.LANCZOS).save(dst, quality=90, method=6)
    rug = Image.open(D+'rug.png'); box = rug.getchannel('A').point(lambda v: 255*(v > 200)).getbbox(); print('rug', box)
    pad = 60; rug = rug.crop((box[0]-pad, box[1]-30, box[2]+pad, box[3]+pad))
    rug.resize((1600, round(1600*rug.height/rug.width)), Image.LANCZOS).save(TABLE+'sadu-rug.webp', quality=86, method=6)
    print(Image.open(TABLE+'sadu-rug.webp').size)
