"""Makes client/public/assets/fonts/suits.woff: the letters ♠ ♥ ♦ ♣ as our own card signs (from cardFace.ts), so no phone shows its own or an emoji.
Run from the project folder: python tools/art/suit_font.py   (needs fontTools)"""
import re
from fontTools.fontBuilder import FontBuilder
from fontTools.misc.transform import Transform
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

SIZE, MIDDLE, WIDE = 34, 350, 860  # units per drawing step, height of the middle above the line, letter width (of 1000)
source = open('client/src/components/cards/cardFace.ts', encoding='utf8').read()
letters = {'spades': 0x2660, 'hearts': 0x2665, 'diamonds': 0x2666, 'clubs': 0x2663}

def letter(path):
    pen = T2CharStringPen(WIDE, None)
    if path:
        parse_path(path, TransformPen(pen, Transform(SIZE, 0, 0, -SIZE, WIDE / 2, MIDDLE)))
    return pen.getCharString()

shapes = {n: letter(re.search(n + r": \{\s*color: '[^']+',\s*shape:\s*'<path d=\"([^\"]+)\"", source)[1]) for n in letters}
font = FontBuilder(1000, isTTF=False)
font.setupGlyphOrder(['.notdef', *letters])
font.setupCharacterMap({code: n for n, code in letters.items()})
font.setupCFF('KammelhomSuits', {}, {'.notdef': letter(''), **shapes}, {})
font.setupHorizontalMetrics({n: (WIDE, 0) for n in ['.notdef', *letters]})
font.setupHorizontalHeader(ascent=800, descent=-200)
font.setupNameTable({'familyName': 'Kammelhom Suits', 'styleName': 'Regular'})
font.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
font.setupPost()
font.font.flavor = 'woff'
font.save('client/public/assets/fonts/suits.woff')
