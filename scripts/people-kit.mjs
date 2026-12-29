// The drawing parts of the computer players' faces (used by draw-faces.mjs). One 128 x 128 grid, middle line x = 64.
// Lines: 3.5 outside, about 2.6 for the edge of the cloth, about 2 for folds.
const INK = '#140d08';
const SKINS = {
  fair: ['#f3cfa8', '#dda77c', '#a8674a'],
  light: ['#e8ba8e', '#cc9064', '#96573c'],
  wheat: ['#d9a272', '#b9794d', '#80462c'],
  tan: ['#c08655', '#9c6339', '#673720'],
  brown: ['#97633f', '#754727', '#472413'],
  deep: ['#7e5236', '#5c3722', '#331a0e'],
};
const HAIRS = { black: ['#231a16', '#4a3a31'], brown: ['#3d281c', '#674733'], mixed: ['#5d534c', '#8d8178'], grey: ['#a39a90', '#c9c1b6'], white: ['#e4dfd5', '#ffffff'] };

// ---------------------------------------------------------------- small helpers
const r = (n) => String(Math.round(n * 10) / 10).replace(/^(-?)0\./, '$1.');
const pair = (a, b) => r(a) + (r(b)[0] === '-' ? '' : ' ') + r(b);
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra ? ' ' + extra : ''}/>`;
/** Outlined shape: 3.5 is the outside line, 1.8 inside lines. */
const shape = (d, fill, width = 3.5) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${width}"/>`;
const line = (d, color = INK, width = 1.8, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${extra ? ' ' + extra : ''}/>`;
const flip = (points) => points.map(([x, y]) => [128 - x, y]);
/** A soft curve through points, as short relative beziers. */
function curve(p, move = 'M') {
  let d = move ? move + pair(...p[0]) : '';
  let at = p[0].map((n) => Math.round(n * 10) / 10);
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c;
    const q = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]];
    const rel = q.map((n, k) => Math.round((n - at[k % 2]) * 10) / 10);
    d += 'c' + rel.map((n, k) => (k && r(n)[0] !== '-' ? ' ' : '') + r(n)).join('');
    at = [Math.round((at[0] + rel[4]) * 10) / 10, Math.round((at[1] + rel[5]) * 10) / 10];
  }
  return d;
}
/** The closed shape between two curves. */
const between = (a, b, corner = '') => { const back = [...b].reverse(); return curve(a) + corner + 'L' + pair(...back[0]) + curve(back, '') + 'Z'; };
const mix = (a, b, u) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * u, p[1] + (b[i][1] - p[1]) * u]);

// ---------------------------------------------------------------- turning the head
/** Moves every point of finished drawings with f(x, y) => [x, y]. No arcs, no transforms inside. */
function bend(svg, f) {
  const round = (n) => Math.round(n * 10) / 10;
  const bent = (d) => {
    let out = '', x = 0, y = 0, sx = 0, sy = 0, at = [0, 0];
    for (const [, cmd, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
      const n = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number), low = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
      if (C === 'Z') { out += 'z'; [x, y, at] = [sx, sy, f(sx, sy).map(round)]; continue; }
      const size = { M: 2, L: 2, T: 2, H: 1, V: 1, Q: 4, S: 4, C: 6 }[C];
      if (!size) throw new Error('cannot bend ' + cmd);
      for (let i = 0; i < n.length; i += size) {
        const p = [];
        if (C === 'H') p.push([n[i] + (low ? x : 0), y]);
        else if (C === 'V') p.push([x, n[i] + (low ? y : 0)]);
        else for (let k = 0; k < size; k += 2) p.push([n[i + k] + (low ? x : 0), n[i + k + 1] + (low ? y : 0)]);
        [x, y] = p.at(-1);
        const q = p.map(([a, b]) => f(a, b).map(round)), name = C === 'M' && !i ? 'M' : 'HV'.includes(C) || C === 'M' ? 'l' : C.toLowerCase();
        out += name + q.map(([a, b]) => (name === 'M' ? pair(a, b) : pair(a - at[0], b - at[1]))).reduce((a, b) => a + (b[0] === '-' ? '' : ' ') + b);
        at = q.at(-1);
        if (C === 'M' && !i) [sx, sy] = [x, y];
      }
    }
    return out;
  };
  return svg.replace(/ d="([^"]*)"/g, (_, d) => ` d="${bent(d)}"`)
    .replace(/<(circle|ellipse) cx="([^"]*)" cy="([^"]*)" (?:r="([^"]*)"|rx="([^"]*)" ry="([^"]*)")/g, (_, tag, cx, cy, q, rx = q, ry = q) => {
      const [a, b] = f(+cx, +cy), wide = +rx > 5 ? (f(+cx + +rx, +cy)[0] - f(+cx - +rx, +cy)[0]) / 2 : +rx; // small round things stay round
      return `<ellipse cx="${r(a)}" cy="${r(b)}" rx="${r(wide)}" ry="${ry}"`;
    });
}
const mirrored = (svg) => bend(svg, (x, y) => [128 - x, y]);
/** How a turned head looks: what is in front goes sideways, the outline stays, the far half gets narrower.
 *  turn -3 to 3 (0 = straight at us), nod up (-) or down (+). */
function turning({ turn = 0, nod = 0 }) {
  const D = Math.sign(turn) * [0, 4.2, 7.6, 10.4][Math.abs(turn)], P = nod * 1.7;
  const at = (x, y, wide) => {
    const u = Math.min(1, Math.abs(x - 64) / (wide + Math.max(0, y - 72) * 0.55)), front = 1 - u * u;
    const down = y < 44 ? 0.5 + Math.max(0, y - 8) / 72 : y < 94 ? 1 : Math.max(0.3, 1 - (y - 94) / 32);
    return [x + D * front * down, y + P * front * Math.max(0, 1 - ((y - 62) / 46) ** 2)];
  };
  return {
    D,
    cloth: (s) => bend(s, (x, y) => at(x, y, 40)),
    bare: (s) => bend(s, (x, y) => {
      const [a, b] = at(x, y, 33), far = Math.max(0, ((x - 64) * Math.sign(D) - 13) / 9); // the far side: a dip at the eye, then the cheekbone
      return [a + (D ? (D / 10) * far * (1.3 * Math.exp(-(((y - 69) / 6) ** 2)) - 1.9 * Math.exp(-(((y - 56) / 6) ** 2))) : 0), b];
    }),
    /** Hair and hats go round the back of a turned head, so they get deeper on the near side. */
    round: (s) => (D ? bend(s, (x, y) => { const n = Math.max(0, (64 - x) * Math.sign(D)) / 21; return [x - Math.sign(D) * (2 + Math.abs(D) / 2) * Math.min(1.15, n * n), y]; }) : s),
    neck: (s) => bend(s, (x, y) => [x + D * (y < 98 ? 0.55 : 0.32), y]),
    body: (s) => bend(s, (x, y) => [x + D * 0.32 * Math.max(0, 1 - ((x - 64) / 64) ** 2), y]),
    things: (s) => (D ? `<g transform="translate(${r(D * 0.3)})">${s}</g>` : s),
    /** The nose stands out, so it goes further than the face, most of all at its tip. */
    nose: (s) => (D ? bend(s, (x, y) => [x + D * 0.3 * Math.min(1, Math.max(0, (y - 54) / 16)), y]) : s),
  };
}

// ---------------------------------------------------------------- cloth
const CLOTHS = {
  shemagh: { base: '#fff4ec', check: '#b51f29', shade: '#5e0f16', deep: '#5f1d1c', },
  ghutra: { base: '#fffdf7', shade: '#6f655f', deep: '#9b9085' },
};
/** A line that is thin at both ends and w wide in the middle: every fold inside the cloth is drawn with it. */
const crease = (p, w = 2, color = INK, extra = '') => path(creaseLine(p, w), color, extra);
function creaseLine(p, w) {
  const n = p.length - 1, off = (s) => p.map(([x, y], i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = (s * w * Math.sin((Math.PI * i) / n)) / 2;
    return [x - ((b[1] - a[1]) / l) * k, y + ((b[0] - a[0]) / l) * k];
  });
  return curve(off(1)) + curve(off(-1).reverse(), 'L') + 'Z';
}
/** One panel of cloth between two curves with the same number of points. The checks run along it and bend with it.
 *  n = rows of checks, late = the point where every second row begins (where the cloth spreads out). */
function panel(kind, a, b, { n = 5, w = 1.6, late = 0, width = 1.8, use, corner, end } = {}) {
  const c = CLOTHS[kind];
  let s = `<path class="p" d="${between(a, b, corner)}" fill="${c.base}"${width ? ` stroke="${INK}" stroke-width="${width}"` : ''}/>`;
  if (c.check) {
    const rows = ['', ''], pts = use ?? a.map((_, i) => i);
    for (let i = 0; i < n; i++) rows[i % 2] += curve(mix(a, end ? [...b.slice(0, -1), end] : b, (i + 0.5) / n).filter((_, j) => pts.includes(j) && (i % 2 === 0 || j >= late)));
    const row = (d, shift) => `<path d="${d}" stroke-dasharray="${w} ${r(w * 0.85)}"${shift ? ` stroke-dashoffset="${r(w * 0.92)}"` : ''}/>`;
    s += `<g class="k" fill="none" stroke="${c.check}" stroke-width="${w}" stroke-linecap="butt">${row(rows[0])}${row(rows[1], 1)}</g>`;
  }
  return s;
}
// The LEFT side of the cloth seen from the front (the right side is its mirror). Point 0 is at the forehead.
const TOP_IN = [[64, 39.5], [57, 43.5], [49, 47.5], [43.5, 55], [41.5, 67]];
const TOP_MID = [[64, 29], [53, 30.5], [43, 34], [37, 44], [34.5, 57]];
const TOP_OUT = [[42, 30], [38, 31.5], [33.5, 35], [29, 44], [26.5, 56]];
const SIDES = { // [front edge, fold in the middle, outside edge] below the temple
  down: [[[42, 80], [44, 92], [42, 107], [39, 134]], [[34, 71], [33, 85], [29, 101], [22, 134]], [[25, 69], [23.5, 82], [15, 95], [-6, 106]]],
  long: [[[42, 80], [44, 92], [43.5, 107], [41, 134]], [[34, 71], [33.5, 86], [31, 104], [28, 134]], [[25, 69], [23, 84], [19, 102], [13, 134]]],
  back: [[[42, 80], [41.5, 90], [38.5, 101], [32, 118]], [[33.5, 70], [32, 83], [28, 97], [21, 118]], [[25, 68], [22.5, 79], [18, 93], [9, 118]]],
  cross: [[[42, 79], [45, 92], [57, 101], [75, 102], [92, 95], [105, 83.5]], [[33.5, 74], [33, 98], [47, 115], [72, 118], [96, 106], [111, 90]], [[25, 70], [19, 98], [33, 124], [66, 135], [101, 118], [117, 97]]],
  up: [[[41.5, 68], [41.5, 69], [41.5, 70], [41.5, 71]], [[34.5, 60], [34.5, 63], [34.5, 66], [35, 69]], [[26.5, 58], [27, 61], [28, 64], [29, 67]]],
};
const FOLDS = { // [points, width] of the creases; two different sets so that left and right are never twins
  down: [
    [[[[39, 38], [36, 52], [38, 70], [37, 90], [35, 112]], 2.2], [[[33, 40], [30.5, 54], [30, 72], [27, 90], [18, 116]], 2.4], [[[29, 74], [25, 90], [14, 104], [4, 114]], 1.8]],
    [[[[46, 37], [40, 47], [37.5, 60], [38.5, 78], [38.5, 96]], 1.9], [[[33, 38], [29.5, 52], [30.5, 68], [29, 84]], 2.2], [[[36, 96], [33, 108], [31, 128]], 1.8], [[[28, 82], [21, 97], [10, 110]], 2]],
  ],
  back: [
    [[[[40, 37], [36, 52], [38, 68], [38, 84], [35, 99], [29, 116]], 2.2], [[[33, 38], [30, 54], [29.5, 70], [26.5, 88], [18, 114]], 2.4]],
    [[[[45, 37], [38.5, 48], [37.5, 66], [36.5, 84], [32, 101], [25, 118]], 2.2], [[[32, 40], [29, 56], [28.5, 70], [24.5, 88], [15, 114]], 2.2]],
  ],
  long: [
    [[[[39, 38], [36, 52], [38, 70], [37, 90], [36, 120]], 2.2], [[[33, 40], [30, 54], [30, 72], [27.5, 92], [23, 122]], 2.4]],
    [[[[45, 37], [39, 47], [37.5, 62], [39, 80], [38, 104]], 2], [[[32, 40], [29, 56], [30, 74], [27, 94]], 2.2], [[[34, 92], [32, 108], [30, 130]], 1.8]],
  ],
  cross: [0, 1].map(() => [[[[33, 40], [30, 58], [28, 80], [36, 109], [66, 125], [96, 111], [112, 92]], 2.6], [[[39, 38], [36, 54], [37, 76], [45, 98], [66, 112], [92, 104], [108, 88]], 2.2], [[[41, 60], [40, 78], [46, 95], [62, 104.5], [84, 102]], 1.7]]),
  up: [[], []],
};
const railsOf = (how) => [[...TOP_IN, ...SIDES[how][0]], [...TOP_MID, ...SIDES[how][1]], [...TOP_OUT, ...SIDES[how][2]]];
/** The woven cloth of one side, without folds and outlines. */
function weave(kind, how) {
  const [IN, MID, OUT] = railsOf(how), use = how === 'cross' ? [0, 2, 4, 5, 6, 7, 8, 9, 10] : [0, 2, 4, 6, 7, 8], wide = how === 'down', c = CLOTHS[kind], corner = wide ? 'L-8 136' : '';
  return panel(kind, MID, OUT, { n: wide ? 9 : 7, late: 4, use, width: 0, corner, end: wide && [-14, 130] }) + panel(kind, IN, MID, { n: 7, use, width: 0 }) + path(between(MID, OUT, corner), c.shade, 'opacity=".13"');
}
function folds(kind, how, right, set, bare) {
  const m = right ? flip : (p) => p, c = CLOTHS[kind], [IN, , OUT] = railsOf(how);
  let s = right ? path(between(m(IN), m(OUT), how === 'down' ? 'L136 136' : ''), c.shade, 'opacity=".12"') : '';
  const shadows = FOLDS[how][set].map(([p, w]) => creaseLine(m(p.filter((_, i) => p.length < 6 || i % 2 === 0 || i === p.length - 1).map(([x, y]) => [x - 1.6, y])), w * 2.6));
  const drawn = FOLDS[how][set].map(([p, w]) => creaseLine(m(p), w)), dark = c.check ? 9 : how === 'cross' ? 2 : 1;
  s += path(shadows.join(''), c.shade, `opacity="${c.check ? '.25' : '.2'}"`) + path(drawn.slice(0, dark).join(''), INK);
  if (drawn[dark]) s += path(drawn.slice(dark).join(''), '#b3a9a1'); // white cloth: few black folds, or it looks like hair
  return s + line(curve(m(IN)), INK, 2.6) + line(curve(m(OUT.slice(bare ? 2 : 0))) + (how === 'cross' ? curve(m([[105, 83.5], [111.5, 89], [117, 97]])) : ''), INK, 3.5);
}
/** One or both sides thrown up: the cloth comes from behind the neck, bends round under itself beside the jaw, goes up along the head
 *  and over the عقال, and its pointed end falls on the other side. The عقال stays seen in front. */
const UP_OUT = [[43.5, 87], [38.5, 93.5], [31, 92], [25, 84.5], [22, 75], [21.5, 63], [24, 47.5], [30, 31], [39, 17.5], [52, 8.5], [67, 4.8], [81, 6], [93, 13.5], [101, 26]];
const UP_IN = [[41.5, 89], [38, 87.5], [35.8, 82.5], [35.2, 76], [36, 68], [38.4, 58], [40.6, 47], [42.6, 35.5], [48, 25.5], [57.5, 18.5], [69, 15.8], [80, 17], [88, 22.5], [93, 32]];
const UP_BACK = [[39.6, 57], [41, 66], [42, 75], [44, 82], [43.5, 87], [38.5, 93.5]]; // the back side of the cloth, seen inside the bend
function lifted(kind, left, right) {
  const c = CLOTHS[kind], soft = c.check ? INK : '#b3a9a1', part = (a, b, u, from, to) => mix(a, b, u).slice(from, to);
  const one = (m, under) => {
    const o = m(UP_OUT), i = m(UP_IN), k = m(UP_BACK), inner = [i[5], i[4], i[3], i[2], i[1], o[1]], [tip] = m([[under ? 95 : 102, under ? 30 : 38]]);
    return panel(kind, k, inner, { n: 4, w: 1.7, width: 0 }) + path(between(k, inner), c.shade, `opacity="${c.check ? '.55' : '.42'}"`) + line(curve(k.slice(0, 5)), INK, 2.4) +
      panel(kind, o, i, { n: 9, w: 1.7, width: 0, corner: 'L' + pair(...tip) }) +
      path(between(part(o, i, 0.62, 2, 12), i.slice(2, 12)), c.shade, 'opacity=".26"') + path(between(o.slice(0, 5), part(o, i, 0.42, 0, 5)), c.shade, 'opacity=".24"') + path(creaseLine(part(o, i, 0.4, 3, 11), 6), c.shade, 'opacity=".2"') + path(creaseLine(part(o, i, 0.18, 4, 11), 3), '#fff', 'opacity=".3"') +
      crease(part(o, i, 0.45, 2), 2) + crease(part(o, i, 0.7, 1, 8), 1.9, soft) + crease(part(o, i, 0.72, 9), 1.5, soft) +
      line(curve(o.slice(3)) + 'L' + pair(...tip) + 'L' + pair(...i.at(-1)) + curve(i.slice(2).reverse(), ''), INK, 2.8) + crease([i[4], i[3], i[2], i[1], m([[41.5, 88.5]])[0]], 2.6) + crease([o[5], o[4], o[3], o[2], o[1], o[0], k[3]], 3.2);
  };
  return (right ? one(flip, left) : '') + (left ? one((p) => p) : '');
}
/** Where a side is thrown up, the rest of the same cloth hangs down the back: its edge and folds run on from the bend. */
function hanging(kind, m) {
  const a = m([[56, 66], [56, 84], [55, 100], [52, 120]]), b = m([[25, 76], [25, 85], [25, 96], [18, 120]]), c = CLOTHS[kind];
  return panel(kind, b, a, { n: 9, w: 1.7, width: 0 }) + path(between(b, a), c.shade, `opacity="${c.check ? '.34' : '.24'}"`) + path(between(mix(a, b, 0.45), a), c.shade, 'opacity=".3"') + line(curve(b), INK, 3) + crease(m([[29, 86], [31.5, 94], [31, 103], [28, 118]]), 2.2) + crease(m([[36, 88], [39, 96], [39.5, 105], [38, 118]]), 2);
}
function headcloth({ wear: kind, agal = 'black', left = 'down', right = left, set = 0, askew = 0, tilt = 0, bisht }) {
  const behind = left === 'back' || right === 'back', tuck = (how, x) => (how === 'back' ? `<g clip-path="url(#s)">${x}</g>` : x); // that side goes behind the shoulder
  const c = CLOTHS[kind], bare = agal === 'none';
  const dome = bare ? [[33, 36], [36, 23], [45, 14], [55, 10.8], [64, 10]] : [[38.5, 32], [38.5, 22], [46, 14], [55, 10.8], [64, 10]];
  const crown = panel(kind, dome, [[64, 32], [64, 26], [64, 20], [64, 15], [64, 10]], { n: 9, width: 0, use: [0, 1, 2, 4] });
  const leftSide = folds(kind, left, 0, set, bare), rightSide = folds(kind, right, 1, 1 - set, bare);
  const sides = crown + mirrored(crown) + (right === 'cross' ? [1, 0] : [0, 1]).map((isLeft) => (isLeft ? tuck(left, weave(kind, left) + leftSide) : tuck(right, mirrored(weave(kind, right)) + rightSide))).join('');
  const foot = { down: [134, 38], long: [104, 42], back: [104, 42], cross: [104, 40], up: [92, 46] }, [ry, rx] = foot[right], [ly, lx] = foot[left];
  return {
    back: path(`M42 40H86L${128 - rx} ${ry}L${lx} ${ly}Z`, c.deep) + (left === 'up' || right === 'up' ? `<g transform="rotate(${tilt} 64 104)">${(left === 'up' ? hanging(kind, (p) => p) : '') + (right === 'up' ? hanging(kind, flip) : '')}</g>` : ''),
    clip: (behind ? `<clipPath id="s"><path d="${bisht ? 'M-20 137C4 111 24 104 46 99H82C104 104 124 111 148 137' : 'M-20 137C4 113 20 105.5 46 99.5H82C108 105.5 124 113 148 137'}V-9H-20Z" transform="rotate(${-tilt} 64 104)"/></clipPath>` : ''),
    front: sides + path('M64 10C80 10 90 16 89 32H76C78 22 72 14 64 10Z', c.shade, 'opacity=".2"') + line(curve([...dome, ...flip(dome).reverse().slice(1)]), INK, 3.5) +
      marzam(c) + (askew ? `<g transform="rotate(${askew} 64 28)">${AGALS[agal]()}</g>` : AGALS[agal]()) + (left === 'up' || right === 'up' ? lifted(kind, left === 'up', right === 'up') : ''),
  };
}
/** لثام: one end drawn across the nose and mouth against the dust. */
function veil(kind) {
  const top = [[40, 63], [51, 67], [64, 65.5], [77, 67], [88, 63]], low = [[34, 98], [46, 112], [63, 117], [80, 113], [93, 99]], c = CLOTHS[kind];
  return panel(kind, top, low, { n: 15, width: 0 }) + crease([[41, 68], [52, 80], [68, 88], [86, 88]], 6, c.shade, 'opacity=".25"') + crease([[41, 67], [52, 78], [68, 85], [86, 85]], 2) + crease([[39, 82], [52, 95], [68, 101], [86, 100]], 2.2) +
    crease([[87, 66], [80, 76], [70, 80]], 1.6) + line(curve(top) + curve(low), INK, 2.8);
}
/** The ironed fold that stands up in the middle of the forehead. */
const marzam = (c) =>
  path('M64 38V28H73C69 33 68.500 37 70 41Z', c.shade, 'opacity=".34"') + path('M64 38V29H61C61.500 33 61.500 37 60.500 40Z', '#fff', 'opacity=".5"') + crease([[64, 41], [64.6, 36], [64.4, 32], [64, 27]], 2.4) + crease([[52, 45], [54.5, 40], [54, 35], [51, 30]], 1.3) + crease([[77, 45.5], [74, 40], [75, 35], [78, 30]], 1.3);
const AGALS = {
  none: () => '',
  black: () => {
    const lo = 'M38.500 33.500Q64 25 89.500 33.500', up = 'M39.500 28Q64 19.500 88.500 28';
    return line(up + lo, INK, 6.4) + line(up + lo, '#2b2420', 3) + line('M42 26Q64 18.300 85 25.600M41 31.500Q64 23.600 86 31', '#8a7d72', 1.1, 'stroke-dasharray="1.500 1.200"');
  },
  gold: () => {
    const up = 'M40 27L50 22.500H78L88 27', lo = 'M39 33L49 28.500H79L89 33';
    return line(up + lo, INK, 7) + line(up + lo, '#d9a637', 4) + line(up + lo, '#8a5d17', 4, 'stroke-dasharray=".5 1.500" stroke-linecap="butt"') + line('M42 25L50 21.500H77M41 31L49 27.500H78', '#ffe9a6', 1) +
      line('M50 22V29M78 22V29', INK, 7) + line('M49 22V28.500M77 22V28.500', '#5d4f45', 1.200);
  },
};

// ---------------------------------------------------------------- body
const THOBES = { white: ['#fffcf4', '#d9cdbb'], cream: ['#f1e3c8', '#cfb993'], grey: ['#8f9296', '#6b6e74'], navy: ['#43505f', '#2f3945'], brown: ['#7c5d45', '#5c4230'], olive: ['#77755a', '#575540'], teal: ['#4f7f7a', '#38605c'], wine: ['#7d3b40', '#5b272c'], sand: ['#c9ab78', '#a98a58'], black: ['#3a3431', '#272220'] };
function thobe({ color = 'white', collar = 'stand' } = {}) {
  const [a, b] = THOBES[color];
  return shape('M2 136C4 114 20 106 46 100H82C108 106 124 114 126 136Z', a) +
    path('M82 101C106 107 122 115 124 136H98C100 122 94 110 82 101Z', b) +
    path('M58 110H70V136H58Z', b, 'opacity=".35"') + line('M58.500 109V136M69.500 109V136', INK, 1.200) +
    (collar === 'stand'
      ? shape('M48 97C52 103 76 103 80 97L81 105C76 112 52 112 47 105Z', a, 2.2) + line('M64 102V110', INK, 1.6) + `<circle cx="66.800" cy="106" r="1.200" fill="${b}" stroke="${INK}" stroke-width=".8"/>`
      : shape('M47 98L64 107L81 98L87 105L73 117L64 107L55 117L41 105Z', a, 2.2) + path('M81 98L87 105L73 117L70 112Z', b, 'opacity=".6"')) +
    `<g fill="${b}" stroke="${INK}" stroke-width=".8"><circle cx="64" cy="117" r="1.400"/><circle cx="64" cy="125" r="1.400"/></g>`;
}
/** The winter cloak with wool inside. */
function farwa(color) {
  const [a, b] = BISHTS[color], l = 'M44 97C22 102 2 110 -4 136H46C50 122 50 110 44 97Z', e = 'M45 98C50 110 50 122 46 136';
  const one = shape(l, a) + line('M26 108C20 116 17 126 17 136', b, 2.2) + line(e, INK, 14) + line(e, '#f1e6cf', 10.5) + line('M43 102l3 2M48 107l3-1M45 113l4 1M49 119l3-1M45 124l4 1', '#bda988', 1.5);
  return one + mirrored(one);
}
const TOPS = {
  hoodie: ({ color }) => {
    const [a, b] = THOBES[color];
    return shape('M2 136C4 114 20 106 46 100H82C108 106 124 114 126 136Z', a) + path('M82 101C106 107 122 115 124 136H98C100 122 94 110 82 101Z', b) +
      shape('M38 101C35 90 44 85 52 87V97C57 106 71 106 76 97V87C84 85 93 90 90 101C88 112 74 117 64 120C54 117 40 112 38 101Z', a, 2.6) + path('M78 88C84 86 91 91 88.500 101C87 109 78 113 69 116C78 108 80 98 78 88Z', b) + line('M55 113C54 120 55 124 54 128M73 113C74 120 73 124 74 127', '#f3e8d2', 2);
  },
  apron: (o) => thobe(o) + shape('M44 113Q64 119 84 113L88 136H40Z', '#5b4029', 2.4) + line('M45 113L41 101M83 113L87 101', INK, 4.6) + line('M45 113L41 101M83 113L87 101', '#5b4029', 2.2) + line('M47 117Q64 122 81 117', '#a98457', 1, 'stroke-dasharray="2 1.500"'),
};
/** Small things that tell who somebody is, drawn last. */
const THINGS = {
  whistle: line('M46 101L63 122M82 101L65 122', INK, 4) + line('M46 101L63 122M82 101L65 122', '#b51f29', 1.8) + shape('M56 119H70L72 122H66A5 5 0 1 1 56 122Z', '#d9dde0', 1.8),
  pen: line('M92 118V109', INK, 4.4) + line('M92 116V110', '#3f6ea5', 2) + path('M86 115H101V136H86Z', '#e9e0cf') + line('M86 136V115H101V136', INK, 1.4),
  stethoscope: line('M43 103C42 114 48 122 58 122S70 118 78 121', INK, 5) + line('M43 103C42 114 48 122 58 122S70 118 78 121', '#5b6b78', 2.4) + `<circle cx="80" cy="120" r="4.500" fill="#dfe3e6" stroke="${INK}" stroke-width="1.800"/><circle cx="80" cy="120" r="1.800" fill="#a9b2b8"/>`,
};
const BISHTS = { black: ['#2f2926', '#4b423c'], brown: ['#6a452b', '#8a6140'], maroon: ['#6b2430', '#8d3a45'], camel: ['#b98d57', '#d3ac77'] };
function bisht(color = 'brown') {
  const [a, b] = BISHTS[color];
  const l = 'M46 99C24 104 4 112 -2 136H50C52 122 50 110 46 99Z', rr = 'M82 99C104 104 124 112 130 136H78C76 122 78 110 82 99Z';
  const edge = 'M46.500 99C51 110 52 122 50.500 136M81.500 99C77 110 76 122 77.500 136';
  return shape(l, a) + shape(rr, a) + line('M30 108C24 116 21 126 21 136M39 106C36 116 35 126 36 136', b, 2.2) + line('M98 108C104 116 107 126 107 136M89 106C92 116 93 126 92 136', INK, 2.2, 'opacity=".35"') +
    line(edge, INK, 8) + line(edge, '#cf9c33', 5.4) + line(edge, '#7d5514', 3, 'stroke-dasharray="1 1.300" stroke-linecap="butt"') + line(edge, '#ffe39a', 1, 'stroke-dasharray="1.300 1" stroke-linecap="butt"');
}

// ---------------------------------------------------------------- head and face
const HEADS = { // half width at the eyes, at the jaw, chin half width, chin height
  oval: [21.5, 17, 8, 95], young: [21.5, 16.5, 8, 91.5], wide: [24, 18.5, 9, 93], long: [20.5, 16.5, 8, 98], square: [22, 19.5, 11, 95], round: [23, 19, 10, 93.5], slim: [20, 16.2, 7, 95], heavy: [24, 21.5, 12, 95.5], kid: [23, 19, 9, 89.5], sharp: [22.5, 16, 6, 96.5], block: [22.5, 20.5, 14, 97],
};
/** k: how far the chin goes with a turned head. */
const jaw = ([w, j, c, y], k = 0) => { const X = (n, u = 1) => r(64 + n + k * u); return `C${X(w, 0)} 68 ${X(j + 1, 0.4)} 76 ${X(j, 0.6)} 82C${X(j - 3, 0.8)} ${y - 4} ${X(c)} ${y} ${X(0)} ${y}C${X(-c)} ${y} ${X(-j + 3, 0.8)} ${y - 4} ${X(-j, 0.6)} 82C${X(-j - 1, 0.4)} 76 ${X(-w, 0)} 68 ${X(-w, 0)} 56`; };
function head({ head: h = 'oval', skin = 'wheat', hair = 'black', wear, cloth }, t, bareHead) {
  const [w, j, , y] = HEADS[h], [a, b, l] = SKINS[skin], near = -Math.sign(t.D), k = Math.abs(t.D) / 10;
  const neck = t.neck(shape('M52 84V104C56 109 72 109 76 104V84Z', b, 2.2) + path('M52 86C58 98 70 99 76 88V84H52Z', l, 'opacity=".45"'));
  const ear = (s, back = 0) => { const x = (n) => r(64 + s * (n - back)); return shape(`M${x(w - 2)} 58C${x(w + 5)} 54 ${x(w + 6.5)} 62 ${x(w + 4)} 68C${x(w + 3)} 72 ${x(w)} 73 ${x(w - 2)} 71Z`, s < 0 ? a : b, 2.6) + line(`M${x(w + 1)} 61C${x(w + 3)} 61 ${x(w + 3)} 65 ${x(w + 1)} 67`, l, 1.2); };
  const d = `M${64 + w} 56${jaw(HEADS[h])}C${64 - w} 30 50 22 64 22C78 22 ${64 + w} 30 ${64 + w} 56Z`;
  const face = shape(d, a, 3) +
    path(`M${64 + w - 1.5} 50${jaw([w - 1.5, j - 1, 8, y - 1.5]).split('C').slice(0, 3).map((s, i) => (i ? 'C' + s : '')).join('')}C${64 + 9} ${y - 4} ${64 + j - 5} 86 ${64 + j - 6} 78C${64 + w - 7} 70 ${64 + w - 5} 60 ${64 + w - 1.5} 50Z`, b, 'opacity=".55"');
  if (!bareHead) return { behind: neck, face: cloth(face), ear: '' };
  if (!t.D) return { behind: neck + ear(-1) + ear(1), face, ear: '' };
  // Turned: the far ear almost goes away, the near one comes forward on the head, and the back of the head is seen behind it
  const X = (n) => r(64 + near * n), out = w + 2 + 5 * k, inn = wear === 'buzz' ? w - 1.5 : w - 6;
  const skin2 = near < 0 ? a : b;
  const rim = jaw(HEADS[h]).replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y2) => `${r(64 - near * (x - 64))} ${y2}`).split('C').slice(1, 4).map((q) => 'C' + q).join(''); // far cheek, chin, near jaw
  const hairBack = `M${wear === 'thin' ? `${X(inn + 1)} 46Q${X(inn + 1)} 36 ${X(out - 4)} 33.500` : `${X(inn - 4)} 30L${X(out - 6)} 30`}C${X(out - 2)} 36 ${X(out - 0.5)} 42 ${X(out + 0.1)} 48C${X(out + 0.3)} 46 ${X(out + 0.3)} 51 ${X(out)} 56C${X(out)} 62 ${X(out - 2)} 68 ${X(out - 4.5)} 73L${X(w - 2)} 67L${X(w - 2.5)} 60L${X(inn + 2.5)} 63C${X(inn + 2)} 52 ${X(inn + 1)} 50 ${X(inn + 1)} 46${wear === 'thin' ? '' : `L${X(inn - 4)} 30`}Z`;
  const lobe = near * (w - 2 - 3 * k), E = (n) => r(64 + lobe + near * n);
  return {
    behind: cloth(shape(`M64 22C${X(16)} 21.500 ${X(out)} 30 ${X(out)} 56C${X(out - 0.5)} 68 ${X(w - 2)} 76 ${X(w - 6)} 83Q${X(11)} 92 ${X(8)} 100L64 90Z`, b, 3) + path(`M64 23.500C${X(15)} 23 ${X(out - 1.5)} 31 ${X(out - 1.5)} 56V66H64Z`, skin2)) + neck + ear(-near, 3.4 * k),
    face: cloth(path(d, a) + face.slice(face.indexOf('/>') + 2) + line(`M64 22C${X(-14)} 22 ${X(-w)} 30 ${X(-w)} 56${rim}C${X(j + 0.6)} 79 ${X(w - 2)} 75 ${X(w - 1.6)} 71M64 22C${X(16)} 21.500 ${X(out)} 30 ${X(out)} 56`, INK, 3) + path(hairBack, HAIRS[hair][0], `opacity="${wear === 'thin' ? 1 : 0.78}"`)),
    ear: cloth(path(`M${E(0)} 58C${E(7)} 53.500 ${E(9)} 62 ${E(6)} 68C${E(5)} 72 ${E(2)} 74 ${E(-0.5)} 71Z`, skin2) + line(`M${E(0)} 59C${E(6)} 53.500 ${E(9)} 61 ${E(6)} 68C${E(5)} 72 ${E(2)} 74 ${E(-0.5)} 71.500`, INK, 2.3) + line(`M${E(2.2)} 60.500C${E(5)} 60 ${E(5)} 64 ${E(3)} 67M${E(1)} 63.500Q${E(2.4)} 64.500 ${E(1.4)} 67`, l, 1.2)),
  };
}
function eyes({ skin = 'wheat', eye = 'calm', gap = 10, y = 61, lash = 0, iris, gaze = [0, 0] }) {
  const l = SKINS[skin][2];
  const one = (s) => {
    const X = (n) => r(64 + s * (gap + n)); // n < 0 towards the nose
    if (eye === 'smile' || (eye === 'wink' && s < 0)) return line(`M${X(-4.6)} ${y + 1.5}Q${X(0)} ${y - 4.5} ${X(5)} ${y + 1}`, INK, 2.4);
    if (eye === 'closed') return line(`M${X(-4.8)} ${y}Q${X(0)} ${y + 5} ${X(5)} ${y}`, INK, 2.3) + line(`M${X(-4)} ${y - 4}Q${X(0)} ${y - 6} ${X(5)} ${y - 4}`, l, 1.1);
    const [h, low] = { calm: [3.6, 2.8], open: [4.6, 3.4], big: [5.2, 4], narrow: [2.7, 2.2], old: [3, 2.4], sly: [2.1, 2.7], wink: [4, 3] }[eye], k = lash ? 1.6 : 0;
    const cx = r(64 + s * gap + gaze[0]), cy = r(y + gaze[1]), R = eye === 'big' ? 3.7 : 3;
    return path(`M${X(-4.8)} ${r(y + 0.8)}Q${X(-0.6)} ${r(y - h * 1.75)} ${X(5.2)} ${r(y + 0.2)}Q${X(1)} ${r(y + low * 1.9)} ${X(-4.8)} ${r(y + 0.8)}Z`, '#fffaf2') +
      (iris ? `<circle cx="${cx}" cy="${cy}" r="3.300" fill="${iris}" stroke="${INK}" stroke-width=".7"/><circle cx="${cx}" cy="${cy}" r="1.500" fill="${INK}"/>` : `<circle cx="${cx}" cy="${cy}" r="${R}" fill="#2a1710"/>`) + `<circle cx="${r(cx - 1)}" cy="${r(cy - (low < 2.8 ? 0.3 : 1.2))}" r="${low < 2.8 ? '.7' : 1}" fill="#fff"/>` +
      path(`M${X(-5.4)} ${r(y + 1.4)}Q${X(-1)} ${r(y - h * 1.75 - 3.2)} ${X(5.6 + k)} ${r(y - k)}Q${X(4.6)} ${r(y - 0.3)} ${X(4.6)} ${r(y + 0.5)}Q${X(-0.4)} ${r(y - h * 1.75 + 1)} ${X(-5.4)} ${r(y + 1.4)}Z`, INK) +
      line(`M${X(4.4)} ${r(y + 1.4)}Q${X(1)} ${r(y + low + 1.2)} ${X(-2.5)} ${r(y + low)}`, l, 0.9) +
      (eye === 'old' ? line(`M${X(-3)} ${y + 6}Q${X(1)} ${y + 7.5} ${X(5)} ${y + 5}M${X(7.4)} ${y + 1}L${X(9)} ${y + 0.4}M${X(7)} ${y + 3}L${X(8.6)} ${y + 3.6}`, l, 1) : '');
  };
  return one(-1) + one(1);
}
function brows({ hair = 'black', brow = 'soft', gap = 10, y = 53 }) {
  const c = HAIRS[hair === 'white' ? 'grey' : hair][0];
  const [t, inn, arch, out] = { soft: [2.5, 0, -2.6, 0.9], straight: [2.6, 0, -1.4, 0.4], strong: [3.2, 0, -2.6, 0.9], bushy: [4, 0.2, -1.8, 1], low: [2.6, 0.4, -1, 1.6], raised: [2.5, -0.6, -4.2, 0], thin: [1.7, -0.2, -3, 0.8], arched: [2.8, 0.6, -4.4, 1.2], worry: [2.4, -2, -2.6, 1.8] }[brow];
  const one = (s) => { const X = (n) => r(64 + s * (gap + n)); return path(`M${X(-5.4)} ${r(y + inn)}Q${X(1)} ${r(y + arch - t * 0.7)} ${X(7.5)} ${r(y + out)}Q${X(1)} ${r(y + arch + t)} ${X(-5.4)} ${r(y + inn + t * 0.7)}Z`, c, `stroke="${c}" stroke-width=".9"`); };
  return one(-1) + one(1);
}
function nose({ skin = 'wheat', nose: n = 'straight' }, D = 0) {
  const [, b, l] = SKINS[skin];
  const [w, len] = { straight: [4.6, 74], wide: [5.8, 74], long: [4.6, 76], small: [3.8, 72.5], broad: [6.4, 75], round: [5, 73], high: [4.4, 75] }[n];
  return path(`M65 57C66 63 ${64 + w} ${len - 5} ${64 + w} ${len - 2}Q${64 + w - 1} ${len + 1} 64 ${len}C66 69 65.500 63 65 57Z`, b, 'opacity=".7"') +
    line(`M${64 - w} ${len - 3}Q${64 - w - 0.6} ${len} ${64 - w + 2} ${len - 0.2}Q64 ${len + 2} ${64 + w - 2} ${len - 0.2}Q${64 + w + 0.6} ${len} ${64 + w} ${len - 3}`, l, 1.5) +
    (D ? ridge(D, w, len, l) : n === 'high' ? line('M61.500 57C60 61 61 65 60.200 68', l, 1, 'opacity=".45"') : '') + (n === 'round' ? line(`M61.500 ${len - 3.4}Q64 ${len - 5} 66.500 ${len - 3.4}`, l, 1.1) : '');
}
/** Seen from the side a nose has an edge: from the far brow down to the tip. */
const ridge = (D, w, len, l) => { const X = (n) => r(64 + Math.sign(D) * n); return line(`M${X(4.6)} 55.500C${X(2.2)} 59 ${X(2.6)} 63 ${X(w - 1)} ${len - 6}Q${X(w + 0.8)} ${len - 4.4} ${X(w)} ${len - 2.6}`, l, 1.5, `opacity="${r(0.35 + Math.abs(D) * 0.06)}"`); };
function mouth({ skin = 'wheat', mouth: m = 'smile', y = 82, lip }) {
  const l = lip ?? SKINS[skin][2];
  if (m === 'grin') return path(`M55.500 ${y - 1.5}Q64 ${y + 1.5} 72.500 ${y - 1.5}Q70 ${y + 5.5} 64 ${y + 5.5}Q58 ${y + 5.5} 55.500 ${y - 1.5}Z`, '#fffaf2', `stroke="${INK}" stroke-width="1.700"`);
  if (m === 'laugh') return path(`M54 ${y - 3}Q64 ${y - 0.5} 74 ${y - 3}Q72.500 ${y + 8} 64 ${y + 8}Q55.500 ${y + 8} 54 ${y - 3}Z`, '#6d1f1c', `stroke="${INK}" stroke-width="1.700"`) + path(`M55.400 ${y - 2}Q64 ${y} 72.600 ${y - 2}L71.800 ${y + 1.4}Q64 ${y + 3} 56.200 ${y + 1.4}Z`, '#fffaf2');
  if (m === 'oh') return `<ellipse cx="64" cy="${y + 1}" rx="3.400" ry="3.900" fill="#6d1f1c" stroke="${INK}" stroke-width="1.600"/>`;
  const d = { flat: `M57 ${y + 0.6}L71 ${y + 0.6}`, uneasy: `M56 ${y + 1}Q59.500 ${y - 1.8} 63 ${y + 0.8}T71.500 ${y}`, smile: `M56 ${y - 0.8}Q64 ${y + 4} 72 ${y - 0.8}`, calm: `M57 ${y}Q64 ${y + 2.4} 71 ${y}`, side: `M57 ${y + 0.8}Q65 ${y + 3} 72 ${y - 1.8}` }[m];
  return line(d, INK, 1.9) + (lip ? path(`M57 ${y - 0.4}Q61 ${y - 3} 64 ${y - 1.6}Q67 ${y - 3} 71 ${y - 0.4}Q64 ${y + 7} 57 ${y - 0.4}Z`, lip) + line(d, INK, 1.4) : line(`M61 ${y + 5}Q64 ${y + 6} 67 ${y + 5}`, l, 1.2));
}
const TACHES = {
  soft: 'M64 77.200C60 75.200 55.500 77 52.500 81.200C56 81.800 60 80.900 64 80.400C68 80.900 72 81.800 75.500 81.200C72.500 77 68 75.200 64 77.200Z',
  thick: 'M64 75.800C59 73.800 53.500 76 51 82.600C55 84 60 82.600 64 81.600C68 82.600 73 84 77 82.600C74.500 76 69 73.800 64 75.800Z',
  thin: 'M63.300 78.200C60 77.200 56 78.200 53.500 80.800C57 80.600 60 80.200 63.300 80ZM64.700 78.200C68 77.200 72 78.200 74.500 80.800C71 80.600 68 80.200 64.700 80Z',
};
/** What grows on the cheeks and chin, then [what sits round the mouth and moves with it]. */
function beard({ head: h = 'oval', beard: k = 'none', hair = 'black', turn = 0 }) {
  const [w, j, c, y] = HEADS[h], [a, hi] = HAIRS[hair], tache = path(TACHES.soft, a);
  const both = (low, op) => {
    const X = (n, u) => r(64 + n + turn * u);
    return path(`M${X(0.5 - w, 0)} 60C${X(-w, 0)} 72 ${X(-j - 1, 0.4)} 80 ${X(-j, 0.6)} 84C${X(4 - j, 0.8)} ${low - 2} ${X(-c, 1)} ${low} ${X(0, 1)} ${low}C${X(c, 1)} ${low} ${X(j - 4, 0.8)} ${low - 2} ${X(j, 0.6)} 84C${X(j + 1, 0.4)} 80 ${X(w, 0)} 72 ${X(w - 0.5, 0)} 60L${X(w - 3, 0)} 62C${X(w - 3.5, 0)} 72 ${X(j - 2, 0.6)} 76 ${X(11, 1)} 77.500C${X(7, 1)} 75.500 ${X(3, 1)} 75.500 ${X(0, 1)} 77C${X(-3, 1)} 75.500 ${X(-7, 1)} 75.500 ${X(-11, 1)} 77.500C${X(2 - j, 0.6)} 76 ${X(3.5 - w, 0)} 72 ${X(3 - w, 0)} 62Z`, a, op ? `opacity="${op}"` : `stroke="${INK}" stroke-width="1.600"`);
  };
  const chin = path(`M56 89C60 87.500 68 87.500 72 89C72 ${y - 1} 68 ${y + 2} 64 ${y + 2}C60 ${y + 2} 56 ${y - 1} 56 89Z`, a);
  switch (k) {
    case 'none': return ['', ''];
    case 'moustache': return ['', tache];
    case 'thick': case 'thin': return ['', path(TACHES[k], a)];
    case 'stubble': return [both(y - 1, 0.3), tache];
    case 'trim': return [both(y - 0.5, 0.62), tache];
    case 'goatee': return ['', tache + line('M54.500 81.500C54.500 87 56 90 58 91M73.500 81.500C73.500 87 72 90 70 91', a, 2) + chin];
    case 'chin': return ['', path(TACHES.thin, a) + chin];
  }
  const low = { short: y + 1.5, full: y + 6, long: y + 15 }[k], X = (n) => r(n + turn);
  return [both(low) + line(`M${X(55)} ${y - 1}Q${X(58)} ${low - 2} ${X(62)} ${low - 3}M${X(73)} ${y - 1}Q${X(71)} ${low - 3} ${X(68)} ${low - 3}`, hi, 1.4), ''];
}
/** 1: dark frame, 2: thin round wire. */
const glasses = (kind, y = 61) => kind === 2 ? `<g fill="#ffffff18" stroke="#5a4a3c" stroke-width="1.300"><circle cx="53.500" cy="61.500" r="7.600"/><circle cx="74.500" cy="61.500" r="7.600"/><path d="M61 60Q64 58 67 60" fill="none"/></g>` : `<g fill="#ffffff10" stroke="${INK}" stroke-width="1.900"><path d="${[45, 67].map((x) => `M${x + 5} ${y - 6}h6q5 0 5 5v3q0 5 -5 5h-6q-5 0 -5 -5v-3q0 -5 5 -5Z`).join('')}"/><path d="M61 ${y - 1}Q64 ${y - 3} 67 ${y - 1}" fill="none"/></g>`;

// ---------------------------------------------------------------- put a person together
// The checks are too fine for small pictures: there half of the rows go and the rest get larger checks on pale red
/** Leaves out digits that nobody sees. */
const tidy = (svg) => svg.replace(/\d*\.\d+/g, (n) => r(+n));
const wrap = (body, { bg, small }) =>
  tidy(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" stroke-linejoin="round" stroke-linecap="round">${body.includes('class="k"') ? '<style>@media(max-width:130px){.p{fill:#fbe3dc}.k{opacity:.9}.k path{stroke-width:2.5;stroke-dasharray:2.9 2.2}.k path+path{display:none}}</style>' : ''}<path d="M0 0h128v128H0z" fill="${bg}"/><radialGradient id="g" cx=".28" cy=".22" r=".8"><stop stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><path d="M0 0h128v128H0z" fill="url(#g)"/>${small ? `<g transform="translate(7.700 17) scale(.88)">${body}</g>` : body}</svg>\n`);
const tilt = (a, s) => (a ? `<g transform="rotate(${a} 64 104)">${s}</g>` : s);
/** Everything on the face. Somebody who looks past us still keeps an eye on the table. */
const features = (o, t) => {
  const [cheeks, lip] = beard(o);
  return cheeks + t.nose(nose(o, t.D)) + lip + mouth(o) + eyes(looking(o, t)) + brows(o) + (o.glasses ? glasses(o.glasses) : '');
};
const looking = (o, t) => ({ ...o, gaze: o.gaze ?? [-0.11 * t.D, 0] });
/** A whole picture. Options: see the table in draw-faces.mjs. */
export function man(o) {
  const worn = CLOTHS[o.wear], cloth = worn ? headcloth(o) : { back: '', front: '', clip: '' }, t = turning(o), move = worn ? t.cloth : t.bare;
  const shadow = path('M42 60C44 50 54 45 64 42C74 45 84 50 86 60C80 53 72 50.500 64 48C56 50.500 48 53 42 60Z', SKINS[o.skin][1], 'opacity=".8"');
  const h = head({ ...o, cloth: move }, t, !worn);
  const face = h.behind + h.face + move((worn ? shadow : '') + (o.veil ? eyes(looking(o, t)) + brows(o) : features(o, t)) + (worn ? '' : t.round((HAIRCUTS[o.wear] ?? HATS[o.wear])(o)))) + h.ear;
  return wrap(cloth.clip + t.cloth(cloth.back) + t.body((TOPS[o.top] ?? thobe)(o) + (o.bisht ? bisht(o.bisht) : '') + (o.farwa ? farwa(o.farwa) : '')) + tilt(o.tilt, face + t.cloth(cloth.front + (o.veil ? veil(o.wear) : ''))) + (o.with ? t.things(THINGS[o.with]) : ''), o);
}
// ---------------------------------------------------------------- bare heads and caps
const side_ = (o) => { const w = HEADS[o.head ?? 'oval'][0] - 1.5; return [-1, 1].filter((q) => q !== -Math.sign(o.turn ?? 0)).map((q) => { const X = (n) => r(64 + q * n); return path(`M${X(w)} 63C${X(w + 0.6)} 52 ${X(w)} 44 ${X(w - 3)} 33H${X(w - 7)}C${X(w - 4.5)} 44 ${X(w - 3)} 52 ${X(w)} 63Z`, HAIRS[o.hair ?? 'black'][0], 'opacity=".6"'); }).join(''); };
const hi = (o, d, w = 1.6) => line(d, HAIRS[o.hair ?? 'black'][1], w);
const HATS_IN = { white: '#fffcf4', cream: '#efe0c0', grey: '#9a968f', teal: '#3f6f69', navy: '#3f4f66', black: '#37312e', red: '#a83a35' };
const HELMET = shape('M40 40C37 20 48 11 64 11C80 11 91 20 88 40Z', '#f4f0e6', 3) + path('M74 13C87 18 90 28 87 39H79C81 28 80 19 74 13Z', INK, 'opacity=".14"') + shape('M58 11.500Q64 9 70 11.500L69 34H59Z', '#fffdf7', 2) + shape('M36 42C46 34 82 34 92 42C94 45 92 47 89 46C76 41 52 41 39 46C36 47 34 45 36 42Z', '#f4f0e6', 3);
const HAIRCUTS = {
  wavy: (o) => side_(o) + shape('M42 50C34 38 38 20 54 18C62 9 86 12 88 28C93 36 90 44 86 50C86 42 84 37 80 35C74 37 70 33 66 29C60 34 48 34 45 39C43 43 43 46 42 50Z', HAIRS[o.hair ?? 'black'][0], 3) + hi(o, 'M46 32C50 25 57 26 62 21M70 25C76 30 80 29 84 33M66 16C73 15 79 18 82 23'),
  crop: (o) => side_(o) + shape('M42.500 45C37 27 48 16 64 16C80 16 91 27 85.500 45L82 40L77 43L72 39.500L66 43L60 39.500L54 43L49 40Z', HAIRS[o.hair ?? 'black'][0], 3) + hi(o, 'M50 26C55 21 62 20 68 21M54 32C59 28 66 28 72 30'),
  buzz: (o) => { const [w] = HEADS[o.head ?? 'oval']; return path(`M${64 - w + 1.5} 62C${64 - w} 30 50 23.500 64 23.500C78 23.500 ${64 + w} 30 ${64 + w - 1.5} 62L${64 + w - 5} 54C${64 + w - 5} 46 ${64 + w - 6} 42 ${64 + w - 9} 38C76 36 70 37.500 64 37.500C58 37.500 52 36 ${64 - w + 9} 38C${64 - w + 6} 42 ${64 - w + 5} 46 ${64 - w + 5} 54Z`, HAIRS[o.hair ?? 'black'][0], 'opacity=".78"'); },
  fade: (o) => side_(o) + shape('M43 41C37 28 46 15 60 15C74 11 90 20 86 41C84 37 82 35 79 35C68 38 56 37 49 34C46 35 44 38 43 41Z', HAIRS[o.hair ?? 'black'][0], 3) + hi(o, 'M50 28C54 21 62 19 68 20M56 30C62 25 70 24 76 26'),
  curls: (o) => side_(o) + shape('M42 43C36 40 36 32 41 30C39 22 47 17 52 19C55 12 65 11 69 16C76 12 84 17 83 23C90 24 92 34 86 43C85 39 82 37 78 39C75 35 70 36 67 38C63 35 58 36 56 39C52 36 48 37 46 39C44 39 43 41 42 43Z', HAIRS[o.hair ?? 'black'][0], 3) + hi(o, 'M47 27C49 23 53 23 54 26M59 21C62 18 66 19 66 23M73 23C76 21 79 23 78 27M56 32C59 29 62 30 63 33M70 31C73 29 76 31 76 34'),
  part: (o) => side_(o) + shape('M43 46C36 28 45 17 58 17C74 11 92 22 86 46C85 40 83 36 80 34C70 34 58 31 53 26C51 32 45 36 43 46Z', HAIRS[o.hair ?? 'black'][0], 3) + hi(o, 'M57 22C64 28 74 30 81 30M62 19C70 22 78 23 83 27M47 32C49 28 50 26 51 23'),
  short: (o) => side_(o) + shape('M43 44C38 26 50 18 64 18C78 18 90 26 85 44C84 38 81 34 77 34C68 36 60 36 51 34C47 34 44 38 43 44Z', HAIRS[o.hair ?? 'black'][0], 3) + hi(o, 'M50 27C56 22 66 21 73 23'),
  thin: (o) => { const w = HEADS[o.head ?? 'oval'][0], one = (s) => { const X = (n) => r(64 + s * n); return path(`M${X(w - 1)} 63C${X(w)} 50 ${X(w - 1)} 39 ${X(w - 5)} 32C${X(w - 7)} 40 ${X(w - 4.5)} 46 ${X(w - 5)} 56L${X(w - 3)} 63Z`, HAIRS[o.hair ?? 'black'][0]); }; const near = -Math.sign(o.turn ?? 0); return (near === -1 ? '' : one(-1)) + (near === 1 ? '' : one(1)) + line('M52 29C55 26.500 59 25.500 63 25.500', '#fff', 2, 'opacity=".45"'); },
};
const HATS = {
  plain: (o) => side_(o) + shape('M41.500 44C39 25 48 18 64 18C80 18 89 25 86.500 44C74 40 54 40 41.500 44Z', HATS_IN[o.hat ?? 'white'], 3) + path('M73 19.500C84 22 88 31 85.500 43L77 41.500C80 32 79 25 73 19.500Z', INK, 'opacity=".14"') + line('M43 38.500C55 34.500 73 34.500 85 38.500M64 18V35M52 20.500C49 26 48.500 31 49 36M76 20.500C79 26 79.500 31 79 36', '#8c7f74', 1.1),
  cap: (o) => side_(o) + shape('M42 42C40 24 49 15 64 15C79 15 88 24 86 42Z', HATS_IN[o.hat], 3) + path('M72 16.500C83 20 87 29 84.500 41H77C79 30 77 22 72 16.500Z', INK, 'opacity=".2"') + line('M64 15V34M53 18C49 25 48 32 48 39', INK, 1.2, 'opacity=".6"') + shape('M41 42C48 35 80 35 87 42C92 45 94 48 93 49.500C80 43 50 43 36 49.500C34 48 37 44 41 42Z', HATS_IN[o.hat], 3),
  beret: (o) => side_(o) + shape('M40 40C32 34 38 18 58 16C80 13 98 24 97 36C96 43 90 42 87 40C74 36 54 36 40 40Z', '#4d5338', 3) + path('M76 17C92 21 97 30 95 38C90 41 86 38 80 36C84 28 82 21 76 17Z', INK, 'opacity=".22"') + line('M41 40C54 35.500 74 35.500 87 40', INK, 4.6) + line('M43 40C55 36.500 73 36.500 85 40', '#2f2a24', 2.4),
  helmet: (o) => side_(o) + HELMET,
  taqiyah: (o) => side_(o) + shape('M42 45C39 27 48 17 64 17C80 17 89 27 86 45C74 39 54 39 42 45Z', '#fffcf4', 3) + path('M73 18.500C84 22 88 32 85 44L77 41C80 32 79 24 73 18.500Z', '#8c7f74', 'opacity=".25"') +
    line('M43.500 40C55 34.500 73 34.500 84.500 40', '#b8a88f', 1.2) + line('M46 33C56 28.500 72 28.500 82 33M49 26.500C58 23 70 23 79 26.500', '#b8a88f', 1.7, 'stroke-dasharray=".1 3.200"') + line('M45.500 37C56 31.500 72 31.500 82.500 37M48 30C57 26 71 26 80 30', '#b8a88f', 1.2, 'stroke-dasharray=".1 3.200"'),
};

// ---------------------------------------------------------------- women
const TARHAS = { black: ['#332c2b', '#574c49', '#14100f'], plum: ['#7a4256', '#9d6076', '#4e2535'], teal: ['#3d6a66', '#5f8f89', '#234543'], sand: ['#d8c09a', '#efdcbd', '#a58a62'], rose: ['#c98d85', '#e3b0a8', '#95605a'], blue: ['#4c6382', '#7088a8', '#2d3f58'], cream: ['#efe5d2', '#fffaf0', '#b9a88c'], olive: ['#77784f', '#989a6e', '#4e4f31'], brown: ['#6b4a38', '#8c6852', '#432b1f'], grey: ['#8b8780', '#aeaaa2', '#5f5b55'], white: ['#faf6ec', '#ffffff', '#c4b9a5'] };
const W_OUT = [[64, 9.5], [48, 13], [36, 25], [31.5, 42], [31, 60], [32.5, 76], [30, 90], [19, 101], [7, 110], [8, 118], [36, 121], [64, 122]];
const W_ALL = [...W_OUT, ...flip(W_OUT).reverse().slice(1)];
function abaya({ abaya: k = 'black', trim = '#c9a56b', drape }) {
  const [a, b] = TARHAS[k];
  return shape('M-2 136C2 114 20 106 46 100H82C108 106 126 114 130 136Z', a) + line('M54 104C60 114 62 124 62 136', INK, 6) + line('M54 104C60 114 62 124 62 136', trim, 3) + line('M54 104C60 114 62 124 62 136', INK, 1, 'stroke-dasharray=".8 1.800"') + line('M28 112C22 120 20 128 20 136M100 112C106 120 108 128 108 136', b, 2) + (drape === 'loose' ? shape('M47 95C53 100 75 100 81 95L82 106C76 112 52 112 46 106Z', b, 2.2) : '');
}
/** The طرحة: soft layers around the face, one end across under the chin and over the shoulder. */
function tarha({ tarha: k = 'black', open = 0, m = 0, drape = 'wrap', edge }) {
  if (drape === 'loose') return shayla(k, open, m, edge);
  const [a, b, c] = TARHAS[k], f = m ? flip : (p) => p, ink = k === 'black' ? '#0c0706' : INK;
  const hole = [[64, 34 - open], [52, 37 - open], [44.5, 47 - open / 2], [42.5, 62], [45, 78], [53, 91], [64, 97]];
  const ring = [...hole, ...flip(hole).reverse().slice(1)];
  const up = [[86, 58], [84.5, 79], [75, 95], [60, 102], [42, 101], [24, 97]], lo = [[88, 55], [94.5, 88], [84, 112], [62, 121], [36, 120], [8, 112]];
  return {
    back: shape(curve(W_ALL) + 'Z', a),
    front: `<path d="${curve(W_ALL)}Z${curve(ring)}Z" fill="${a}" fill-rule="evenodd"/>` +
      path(between(flip([[64, 10], [50, 13], [38, 25], [33, 42], [32.5, 60], [34, 78]]), flip([[64, 14], [54, 18], [46, 29], [41.5, 44], [40, 60], [41, 78]])), c, 'opacity=".4"') +
      line(curve([[60, 12], [47, 17], [38.5, 28], [35, 42], [35, 58]]), b, 2.4) +
      crease(f([[78, 14], [58, 21], [44, 32], [38, 48], [37.5, 66], [40, 82]]), 2.6, ink) + crease(f([[88, 22], [91, 38], [90, 56], [91, 70]]), 2, ink) + crease(f([[60, 27], [48, 33], [41, 46], [40, 60]]), 1.6, ink) +
      (edge ? line(curve(ring) + 'Z', edge, 6.4) : '') + line(curve(ring) + 'Z', INK, 2.8) +
      path(between(f(up), f(lo)), a) + line(curve(f(up.slice(1))) + curve(f(lo.slice(1))), INK, 2.4) + line(curve(f(mix(up, lo, 0.14)).slice(1, 5)), b, 2) +
      crease(f(mix(up, lo, 0.4)), 5, c, 'opacity=".5"') + crease(f(mix(up, lo, 0.33)), 2.2, ink) + crease(f(mix(up, lo, 0.66)), 2.4, ink) +
      line(curve(W_ALL), INK, 3.5),
  };
}
/** The same cloth worn loose: both ends hang down in front, one longer than the other. */
function shayla(k, open, m, edge) {
  const [a, b, c] = TARHAS[k], ink = k === 'black' ? '#0c0706' : INK;
  const out = [[64, 9.5], [48, 13], [36, 25], [31.5, 42], [30, 60], [28.5, 78], [24, 94], [14, 108], [8, 134]], inn = [[64, 33 - open], [53, 36 - open], [45, 46 - open / 2], [42.5, 60], [43, 76], [46, 90], [49, 102], [48, 116], [46, 134]];
  const half = (side) => path(between(side(out), side(inn)), a), R = flip, L = (p) => p, f = m ? flip : L;
  const up = [[86, 80], [85, 95], [76, 107], [60, 111], [42, 108], [22, 99]].map((p) => f([p])[0]), lo = [[87, 77], [95.5, 101], [88, 119], [66, 128], [38, 126], [8, 116]].map((p) => f([p])[0]);
  return {
    back: path('M40 40H88L86 108H42Z', c),
    front: half(L) + half(R) + path(between(R(mix(inn, out, 0.62)), R(out)), c, 'opacity=".4"') + line(curve(mix(inn, out, 0.8).slice(1, 6)), b, 2.4) +
      line(curve(mix(inn, out, 0.16).slice(0, 7)) + curve(R(mix(inn, out, 0.16).slice(0, 6))), c, 1.2) + crease(mix(inn, out, 0.5).slice(1, 7), 2.6, ink) + crease(R(mix(inn, out, 0.6)).slice(1, 6), 2.4, ink) +
      (edge ? line(curve(inn) + curve(R(inn)), edge, 6.4) : '') + line(curve(inn) + curve(R(inn)), INK, 2.8) + line(curve(out) + curve(R(out)), INK, 3.5) +
      path(between(up, lo), a) + crease(mix(up, lo, 0.45), 5, c, 'opacity=".5"') + crease(mix(up, lo, 0.38), 2.2, ink) + crease(mix(up, lo, 0.7), 2, ink) + line(curve(mix(up, lo, 0.13).slice(1)), c, 1.2) + line(curve(up.slice(1)) + curve(lo.slice(1)), INK, 2.6),
  };
}
export function woman(o) {
  const p = { mouth: 'smile', brow: 'thin', eye: 'open', nose: 'small', lash: 1, head: 'oval', lip: '#b5564f', ...o, beard: 'none' };
  const things = o.with ? THINGS[o.with] : '';
  const cloth = tarha(o), t = turning(o), h = head({ ...p, cloth: t.cloth }, t), [, b, l] = SKINS[o.skin];
  const hair = o.cap ? shape('M42 54C44 34 54 28 64 28C74 28 84 34 86 54C80 44 73 40.500 64 40.500C55 40.500 48 44 42 54Z', TARHAS[o.cap][0], 1.8)
    : o.open ? (o.m ? mirrored : String)(path('M42 56C42 36 52 27 64 27C76 27 86 36 86 56C82 46 74 39 60 36C54 40 46 46 42 56Z', HAIRS[o.hair ?? 'black'][0])) + hi(o, o.m ? 'M70 34C76 36 81 41 83 46M62 34C54 36 48 41 45 47' : 'M58 34C52 36 47 41 45 46M66 34C74 36 80 41 83 47', 1.2) : '';
  return wrap(t.body(abaya(o)) + tilt(o.tilt, t.cloth(cloth.back) + h.behind + h.face + t.cloth(path('M43 56C45 44 54 38 64 38C74 38 83 44 85 56C80 47 73 43 64 43C55 43 48 47 43 56Z', b, 'opacity=".6"') + hair + `<g fill="#d0604f" opacity=".2"><ellipse cx="50" cy="73" rx="5" ry="3.500"/><ellipse cx="78" cy="73" rx="5" ry="3.500"/></g>` + features(p, t) +
    (o.old ? line('M52 77C50.500 79 50.500 82 51.500 84M76 77C77.500 79 77.500 82 76.500 84', l, 1.1) : '') + cloth.front + (o.helmet ? HELMET : ''))) + t.things(things), o);
}
