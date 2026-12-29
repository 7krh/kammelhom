"""Makes client/public/assets/fonts/suits.woff2: the letters ♠ ♥ ♦ ♣ as our own card signs (from cardFace.ts), so no phone shows its own or an emoji.
Run from the project folder: python tools/art/suit_font.py   (needs fontTools)"""
import re, subprocess, sys, types
from fontTools.fontBuilder import FontBuilder
from fontTools.misc.transform import Transform
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

SIZE, MIDDLE = 25, 340  # units per drawing step, height of the middle above the line (of 1000)
# As wide as in the fonts of the system, so the words beside them stay where they were
WIDE = {'.notdef': 600, 'spades': 570, 'hearts': 600, 'diamonds': 560, 'clubs': 620}
source = open('client/src/components/cards/cardFace.ts', encoding='utf8').read()
letters = {'spades': 0x2660, 'hearts': 0x2665, 'diamonds': 0x2666, 'clubs': 0x2663}

def letter(name, path=''):
    pen = T2CharStringPen(WIDE[name], None)
    if path:
        parse_path(path, TransformPen(pen, Transform(SIZE, 0, 0, -SIZE, WIDE[name] / 2, MIDDLE)))
    return pen.getCharString()

shapes = {n: letter(n, re.search(n + r": \{\s*color: '[^']+',\s*shape:\s*'<path d=\"([^\"]+)\"", source)[1]) for n in letters}
font = FontBuilder(1000, isTTF=False)
font.setupGlyphOrder(['.notdef', *letters])
font.setupCharacterMap({code: n for n, code in letters.items()})
font.setupCFF('KammelhomSuits', {}, {'.notdef': letter('.notdef'), **shapes}, {})
font.setupHorizontalMetrics({n: (WIDE[n], 0) for n in ['.notdef', *letters]})
font.setupHorizontalHeader(ascent=800, descent=-200)
font.setupNameTable({'familyName': 'Kammelhom Suits', 'styleName': 'Regular'})
font.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
font.setupPost()

# fontTools wants the package brotli for woff2; node has the same thing inside
brotli = types.ModuleType('brotli')
brotli.MODE_FONT = 2
brotli.compress = lambda data, **_: subprocess.run(['node', '-e', "process.stdout.write(require('zlib').brotliCompressSync(require('fs').readFileSync(0)))"], input=bytes(data), capture_output=True, check=True).stdout
sys.modules['brotli'] = brotli
font.font.flavor = 'woff2'
font.save('client/public/assets/fonts/suits.woff2')
