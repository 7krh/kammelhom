// Draws the emotes into client/public/assets/emotes: node scripts/draw-emotes.mjs
// Everything with a class moves in client/src/styles/social.css. The people wear their cloth like the ones in draw-faces.mjs.
import fs from 'node:fs';

const OUT = new URL('../client/public/assets/emotes/', import.meta.url);
const INK = '#140d08';
const GOLD = ['#eab43c', '#b97a1e', '#ffe08a'];
const RED = ['#c8443a', '#932a2a', '#f2a08c'];
const WHITE = ['#fffcf4', '#d3c6b2'];
const NAVY = ['#4a5a6c', '#2f3b49'];
/** Skin, its shadow, its lines. */
const SKINS = {
  light: ['#e8ba8e', '#cc9064', '#96573c'],
  wheat: ['#dba676', '#bb7c50', '#80462c'],
  tan: ['#c58c5b', '#a0673d', '#673720'],
  brown: ['#a06a45', '#7c4c2b', '#472413'],
};

// Shapes
const r = (n) => String(Math.round(n * 10) / 10).replace(/^(-?)0\./, '$1.');
const pair = (a, b) => r(a) + (r(b)[0] === '-' ? '' : ' ') + r(b);
const fill = (d, color, extra = '') => `<path d="${d}" fill="${color}"${extra && ' ' + extra}/>`;
const shape = (d, color, width = 4) => fill(d, color, `stroke="${INK}" stroke-width="${width}"`);
const line = (d, color = INK, width = 2.4, extra = '') => fill(d, 'none', `stroke="${color}" stroke-width="${width}"${extra && ' ' + extra}`);
const soft = (d, color, opacity) => fill(d, color, `opacity="${opacity}"`);
const dot = (x, y, radius, color = INK, extra = '') => `<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}"${extra && ' ' + extra}/>`;
const part = (name, body) => `<g class="e-${name}">${body}</g>`;
const at = (x, y, turn, body, scale = 1) => `<g transform="translate(${x} ${y}) rotate(${turn})${scale === 1 ? '' : ` scale(${scale})`}">${body}</g>`;
/** Light from the upper left: colours that run into each other. Each file gets only the ones it uses. */
const LIGHTS = new Map();
function light(kind, where, stops) {
  const text = `${where}>${stops.map(([at, color, opacity = 1]) => `<stop offset="${at}" stop-color="${color}"${opacity === 1 ? '' : ` stop-opacity="${opacity}"`}/>`).join('')}</${kind}Gradient>`;
  if (!LIGHTS.has(text)) LIGHTS.set(text, { id: `el${LIGHTS.size}`, kind });
  return `url(#${LIGHTS.get(text).id})`;
}
const across = (stops, where = 'x1="0" y1="0" x2="1" y2=".25"') => light('linear', where, stops);
const down = (...stops) => across(stops, 'x1="0" y1="0" x2="0" y2="1"');
const round = (stops, where = 'cx=".36" cy=".3" r=".8"') => light('radial', where, stops);
const fade = (color, opacity, where) => across([[0, color, 0], [1, color, opacity]], where);
/** `k` above 0 goes to warm white, below 0 to warm black. */
const tint = (color, k) => '#' + [1, 3, 5].map((i, j) => {
  const c = parseInt(color.slice(i, i + 2), 16), to = k > 0 ? [255, 240, 214][j] : [40, 12, 4][j];
  return Math.round(c + (to - c) * Math.abs(k)).toString(16).padStart(2, '0');
}).join('');
const BRASS = across([[0, '#d99a2e'], [0.16, '#ffe48f'], [0.36, '#f2bc45'], [0.66, '#cf8b26'], [0.88, '#a86217'], [1, '#d89a3c']]);
const MIRROR = 'transform="matrix(-1 0 0 1 128 0)"';
const flip = (points) => points.map(([x, y]) => [128 - x, y]);
const mix = (a, b, u) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * u, p[1] + (b[i][1] - p[1]) * u]);

/** A soft curve through points. */
function curve(p, move = 'M') {
  let d = move + pair(...p[0]);
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c;
    d += `C${pair(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6)} ${pair(c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6)} ${pair(...c)}`;
  }
  return d;
}
const between = (a, b) => curve(a) + curve([...b].reverse(), 'L') + 'Z';
/** A fold: thin at both ends, wide in the middle. */
function crease(p, w, color = INK, extra) {
  const n = p.length - 1;
  const side = (s) => p.map(([x, y], i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n, i + 1)];
    const k = (s * w * Math.sin((Math.PI * i) / n)) / 2 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    return [x - (b[1] - a[1]) * k, y + (b[0] - a[0]) * k];
  });
  return fill(curve(side(1)) + curve(side(-1).reverse(), 'L') + 'Z', color, extra);
}

// The cloth
const CLOTHS = {
  shemagh: { base: '#fff4ec', check: '#b51f29', shade: '#5e0f16', deep: '#5f1d1c' },
  ghutra: { base: '#fffdf7', shade: '#6f655f', deep: '#9b9085' },
};
/** Cloth between two curves. The woven checks run along it and bend with it. */
function panel(cloth, a, b, rows) {
  const c = CLOTHS[cloth];
  const checks = ['', ''];
  for (let i = 0; c.check && i < rows; i++) checks[i % 2] += curve(mix(a, b, (i + 0.5) / rows).filter((_, j) => j % 2 === 0 || j === a.length - 1));
  return fill(between(a, b), c.base, c.check && 'class="p"') +
    (c.check ? `<g class="k" fill="none" stroke="${c.check}" stroke-width="2.1" stroke-linecap="butt"><path d="${checks[0]}" stroke-dasharray="2.1 1.8"/><path d="${checks[1]}" stroke-dasharray="2.1 1.8" stroke-dashoffset="1.9"/></g>` : '');
}
// The left side from the front edge over the forehead to the hem: front edge, middle, outside edge
const TOP = [[[64, 40], [54, 44], [43, 49.5], [35.5, 58], [33, 73]], [[64, 29], [51, 31], [38.5, 35.5], [31, 46], [25.5, 61]], [[36, 30], [32, 32], [26.5, 36], [21.5, 46], [18, 60]]];
const SIDES = {
  down: [[[34, 89], [37.5, 104], [36, 120]], [[24.5, 78], [25, 98], [21, 122]], [[15.5, 77], [11, 96], [4.5, 114]]],
  back: [[[33, 88], [27, 102], [8, 119]], [[24.5, 77], [18, 93], [4, 109]], [[14.5, 74], [10, 86], [2.5, 97]]],
};
const FOLDS = {
  down: [[[[35, 38], [30.5, 54], [32, 72], [31, 94], [28, 117]], 3], [[[27, 42], [23, 58], [22, 78], [17, 98], [11, 113]], 3.2]],
  downRight: [[[[42, 38], [34, 50], [31.5, 66], [33.5, 84], [33, 106]], 2.8], [[[26, 43], [22.5, 60], [22.5, 80], [19, 96]], 3], [[[26, 90], [23, 104], [16, 118]], 2.6]],
  back: [[[[38, 38], [31.5, 54], [30, 72], [25, 90], [9, 111]], 3], [[[26, 43], [22, 60], [20, 78], [6, 100]], 3]],
};
/** One hanging side. It swings from its top, and its folds a little more. */
function side(cloth, how, right, id) {
  const [IN, MID, OUT] = TOP.map((top, i) => [...top, ...SIDES[how][i]]);
  const c = CLOTHS[cloth], m = right ? flip : (p) => p;
  const woven = panel(cloth, MID, OUT, 6) + panel(cloth, IN, MID, 5) + fill(between(IN, OUT), across([[0, c.shade, 0.42], [0.3, c.shade, 0.1], [0.55, '#fff', 0.16], [1, c.shade, 0.34]], 'x1="0" y1="0" x2="1" y2="0"'));
  const hem = curve(m([IN.at(-1), MID.at(-1), OUT.at(-1)]));
  return part(right ? 'right' : 'left',
    (right ? (id ? `<use href="#${id}" ${MIRROR}/>` : `<g ${MIRROR}>${woven}</g>`) + soft(between(m(IN), m(OUT)), c.shade, 0.14) : `<g${id ? ` id="${id}"` : ''}>${woven}</g>`) +
      part('fold',
        FOLDS[right && how === 'down' ? 'downRight' : how].map(([p, w]) => crease(m(p.map(([x, y]) => [x - 2, y])), w * 2.6, c.shade, 'opacity=".24"') + crease(m(p), w)).join('') +
          (c.check ? '' : line(curve(m(mix(IN, OUT, 0.2).slice(2, 7))) + curve(m(mix(IN, OUT, 0.88).slice(3, 7))), c.shade, 1.2, 'opacity=".45"'))) +
      line(curve(m(IN)), INK, 3.2) + line(curve(m(OUT)) + hem, INK, 4));
}
/** The top of the cloth, the ironed fold over the forehead and the two cords that hold it. */
function crown(cloth, id) {
  const c = CLOTHS[cloth];
  const dome = [[31.5, 34], [31.5, 20], [41, 9.5], [52, 5.4], [64, 4.4]], middle = [[64, 34], [64, 26], [64, 18], [64, 11], [64, 4.4]];
  const cords = 'M33 27.500Q64 16.500 95 27.500M32 35Q64 23.500 96 35';
  return `<g id="${id}-top">${panel(cloth, dome, middle, 7)}</g><use href="#${id}-top" ${MIRROR}/>` + fill('M32 34C31 14 46 4 64 4C82 4 97 14 96 34Z', round([[0, '#fff', 0.35], [0.4, c.shade, 0], [1, c.shade, 0.62]], 'cx=".34" cy=".28" r=".85"')) +
    line(curve([...dome, ...flip(dome).reverse().slice(1)]), INK, 4) +
    fill('M64 38V28H75C71 33 70 37 70.500 40Z', c.shade, 'opacity=".36"') + fill('M64 38V29H60.500C61 33 61 36 60 39Z', '#fff', 'opacity=".5"') +
    crease([[64, 41], [64.8, 36], [64.5, 32], [64, 26]], 3.2) + crease([[49, 48.5], [52, 42], [51.5, 36], [47, 30]], 1.8) + crease([[80, 49], [76, 42], [77.500, 36], [81, 30]], 1.8) +
    line(cords, INK, 8.4) + line(cords, across([[0, '#2b231f'], [0.3, '#5b4e46'], [0.6, '#2f2722'], [1, '#1c1512']]), 4.4) + line('M36 24.800Q64 15 91 24.500M35 32.500Q64 22 92 32', '#94877b', 1.4, 'stroke-dasharray="2 1.700"');
}
const mixed = (a, b) => '#' + [1, 3, 5].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) + parseInt(b.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('');
/** Head and shoulders, cut like a sticker. `front` lies over the cloth. */
function person({ cloth, skin, right = 'down', features, front = '', name }) {
  const [a, b, l] = SKINS[skin];
  const neck = 'M50 96V113C55 120 73 120 78 113V96Z';
  const face = 'M64 34C86 34 96 46 96 66C96 78 92.500 86 90 92C85.500 103.500 74.500 109 64 109C53.500 109 42.500 103.500 38 92C35.500 86 32 78 32 66C32 46 42 34 64 34Z';
  return part('body', shape('M23 121C28 114 42 110 50 107H78C86 110 100 114 105 121Q64 131 23 121Z', WHITE[0]) + soft('M80 108C90 111 100 115 104 121Q94 124 82 125Z', WHITE[1], 0.9)) +
    part('head',
      fill(`M34 50H94L${right === 'back' ? '97 90L86 106' : '106 115'}L88 118H40L22 115Z`, CLOTHS[cloth].deep) +
        shape(neck, b, 3) + shape('M46 107C52 115 76 115 82 107L83.500 116C76 124 52 124 44.500 116Z', WHITE[0], 3) + line('M64 114V121', INK, 2) +
        shape(face, round([[0, tint(a, 0.3)], [0.42, a], [0.78, mixed(a, b)], [1, tint(b, -0.12)]], 'cx=".36" cy=".42" r=".72"'), 3.4) +
        fill('M33 72C34 54 47 47 64 42C81 47 94 54 95 72C90 60 78 56 64 53C50 56 38 60 33 72Z', down([0, tint(b, -0.35), 0.95], [0.4, b, 0.7], [1, b, 0])) +
        `<g transform="translate(-4.480 -5.250) scale(1.070)">${part('face', features({ a, b, l }))}</g>` + side(cloth, right, true, right === 'down' && name) + side(cloth, 'down', false, name) + crown(cloth, name)) + front;
}

// Faces
const HAIR = '#231a16';
const nose = ({ b, l }, y = 0) => soft(`M65 ${64 + y}C66 73 71 78 70 82Q68 85 64 84C66 77 65.500 71 65 ${64 + y}Z`, b, 0.75) + line(`M58 ${79 + y}Q56.500 83 60 83Q64 86 68 83Q71.500 83 70 ${79 + y}`, l, 2.2);
const brow = (d, color = HAIR, width = 4.6) => line(d, color, width);
const blush = [44, 84].map((x) => `<ellipse cx="${x}" cy="82" rx="10" ry="7.500" fill="${round([[0, '#d8442f', 0.55], [1, '#d8442f', 0]], 'cx=".5" cy=".5" r=".5"')}"/>`).join('');
const drop = (x, y, turn = 0, scale = 1) => at(x, y, turn, shape('M0 -9C5 -2 7 2 7 5.500A7 7 0 0 1 -7 5.500C-7 2 -5 -2 0 -9Z', round([[0, '#e9fbff'], [0.45, '#9ad4e8'], [1, '#4f9dbd']], 'cx=".38" cy=".5" r=".6"'), 2.8) + line('M-3 5.500Q-3 1.500 -1 -1', '#fff', 2), scale);
const moustache = (y = 86, color = HAIR) => fill(`M64 ${y - 1}C58 ${y - 4} 51 ${y - 1} 46.500 ${y + 5.5}C52 ${y + 6} 59 ${y + 5} 64 ${y + 3.6}C69 ${y + 5} 76 ${y + 6} 81.500 ${y + 5.5}C77 ${y - 1} 70 ${y - 4} 64 ${y - 1}Z`, color);
/** A trimmed beard along the jaw. */
const beard = (color, low = 111) =>
  fill(`M34.500 68C35.500 78 38 86 40 91C44 ${low - 6} 54 ${low} 64 ${low}C74 ${low} 84 ${low - 6} 88 91C90 86 92.500 78 93.500 68L90 70C89 79 85 84 80 86.500C75 83 69 83 64 85C59 83 53 83 48 86.500C43 84 39 79 38 70Z`, color, `stroke="${INK}" stroke-width="1.800"`);
/** White eyes; `look` moves the pupils. */
const eyes = ({ l }, { h = 8, w = 9, y = 69, look = [0, 0], pupil = 4.6 } = {}) =>
  [50.5, 77.5].map((x) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${down([0, '#c9b4a0'], [0.42, '#fffaf2'], [1, '#fffaf2'])}" stroke="${INK}" stroke-width="3"/>`).join('') +
  part('eyes', [50.5, 77.5].map((x) => dot(x + look[0], y + look[1], pupil, round([[0, '#140a06'], [0.45, '#1d0f09'], [0.62, '#5d3319'], [1, '#3a1d0e']], 'cx=".5" cy=".5" r=".5"')) + dot(r(x + look[0] - 1.6), r(y + look[1] - 1.7), 1.6, '#fff')).join('')) +
  line([50.5, 77.5].map((x) => `M${x - 5} ${y + h + 3.4}Q${x} ${y + h + 5} ${x + 5} ${y + h + 3.4}`).join(''), l, 1.4, 'opacity=".7"');

/** An eye under a heavy lid: nothing shows above the line. */
const lidded = (name, lid, body) => `<clipPath id="${name}-lid"><path d="${lid}L100 95H28Z"/></clipPath><g clip-path="url(#${name}-lid)">${body}</g>`;
/** Everything that closes in a blink, and the closed eyes that show for that moment. */
const blinking = (open, y = 72) => part('blink', open) + `<g class="e-shut" opacity="0">${line(`M41.500 ${y}Q50 ${y + 6} 58.500 ${y}M69.500 ${y}Q78 ${y + 6} 86.500 ${y}`, INK, 3.4)}</g>`;

const laugh = (skin) =>
  blush + nose(skin, -2) + part('brows', brow('M43 57.500Q50 50.500 58.500 55.500M69.500 55.500Q78 50.500 85 57.500')) + line('M41.500 71Q50 58.500 58.500 71M69.500 71Q78 58.500 86.500 71', INK, 4.4) +
  part('jaw', fill('M54 101H74C74 109 70 112.500 64 112.500C58 112.500 54 109 54 101Z', HAIR) +
    shape('M44.500 86C56 90 72 90 83.500 86C84 99 75 106 64 106C53 106 44 99 44.500 86Z', down([0, '#3d0d0c'], [1, '#8a2a24']), 3.4) + fill('M48 88.600C58 91 70 91 80 88.600L79 93.500C70 95.500 58 95.500 49 93.500Z', '#fff') + fill('M53 101.500C58 95.500 70 95.500 75 101.500C68 105 60 105 53 101.500Z', '#e2806c')) +
  moustache(80.5);
const wow = (skin) =>
  blush + nose(skin, -2) + part('brows', brow('M43 55.500Q50 48 58.500 53M69.500 53Q78 48 85 55.500')) +
  blinking(eyes(skin, { h: 10.5, w: 10, y: 69, pupil: 4 })) + part('jaw', shape('M64 86.500C72 86.500 75 91.500 75 96.500C75 102 70.500 105.500 64 105.500C57.500 105.500 53 102 53 96.500C53 91.500 56 86.500 64 86.500Z', down([0, '#3d0d0c'], [1, '#8a2a24']), 3.4) + fill('M57 101C60 96.500 68 96.500 71 101C67 103.800 61 103.800 57 101Z', '#e2806c'));
const sad = (skin) =>
  nose(skin, 1) + part('brows', brow('M41 60Q47 54 58 52M70 52Q81 54 87 60')) + blinking(lidded('sad', 'M28 76L40 70.500Q49 62.500 61 66L64 64L67 66Q79 62.500 88 70.500L100 76', eyes(skin, { h: 9, w: 9.5, y: 71, look: [0, 1.5], pupil: 6.4 }) + line('M52 77.500Q56 77 57.500 74M79 77.500Q83 77 84.500 74', '#8fc9de', 2.4)) +
    line('M40 69.500Q49 61.500 60.500 65M88 69.500Q79 61.500 67.500 65', INK, 3), 74) +
  part('jaw', line('M53 101Q64 90 75 101', INK, 4) + line('M60 105.500Q64 103.500 68 105.500', skin.l, 1.8)) + moustache(86.5);
const angry = (skin) =>
  part('flush', fill('M64 40C86 40 95 52 95 68C95 90 80 107 64 107C48 107 33 90 33 68C33 52 42 40 64 40Z', round([[0, '#d23a22', 0.26], [0.6, '#d23a22', 0.16], [1, '#d23a22', 0]], 'cx=".5" cy=".6" r=".6"'))) + blush +
  nose(skin, -1) +
  blinking(lidded('angry', 'M28 64L41 65.500Q51 64.500 61 68.500L64 70L67 68.500Q77 64.500 87 65.500L100 64', eyes(skin, { h: 8, w: 9, y: 70.5, look: [3, 1], pupil: 4.8 })) + line('M41 66Q51 64.500 60.500 68.500M87 66Q77 64.500 67.500 68.500', INK, 3), 71) +
  part('brows', brow('M42 57Q51 55.500 59.500 61.500M86 57Q77 55.500 68.500 61.500', HAIR, 4.4)) +
  part('jaw', line('M51.500 98.500Q57 91.500 63 95.500Q70 100.500 76.500 93.500', INK, 4) + fill('M58.500 104Q64 101.500 69.500 104Q69 111.500 64 111.500Q59 111.500 58.500 104Z', HAIR)) + moustache(86.5);
const think = (skin) =>
  beard('#a39a90', 112) + nose(skin, -1) + blinking(eyes(skin, { h: 7.5, w: 8.5, y: 69, look: [2.6, -3], pupil: 4.6 }), 70) + part('brows', brow('M42 58.500Q50 55.500 59 59', '#8b8279', 5) + brow('M69 55Q77 48 85.500 54', '#8b8279', 5)) +
  moustache(85, '#b5aca2') + line('M57 94.500Q65 97.500 73 92.500', INK, 3.2);

// Hands
/** Joined fingers with one outline, light from the upper left. */
const limb = (parts, [a, b]) =>
  parts.map(([d, w]) => line(d, INK, w + 7.4)).join('') + parts.map(([d, w]) => line(d, b, w)).join('') + `<g transform="translate(-1 -.6)">${parts.map(([d, w]) => line(d, a, r(w - 2.2))).join('')}</g><g transform="translate(-2 -1.4)" opacity=".55">${parts.map(([d, w]) => line(d, tint(a, 0.3), r(w * 0.34))).join('')}</g>`;
/** The end of a ثوب sleeve, wrist at 0 0, arm going down. */
const sleeve = ([a, b]) =>
  shape('M-19 5C-8 9 8 9 19 5L23 32C8 38 -8 38 -23 32Z', a) + soft('M8 8L19 5.500L22 32C18 34 13 35 9 35.500C12 26 11 16 8 8Z', b, 0.9) + line('M-20.500 14C-8 18 8 18 20.500 14', INK, 1.8) + dot(-12, 11.5, 1.6, b, `stroke="${INK}" stroke-width="1"`) + crease([[-15, 17], [-8, 20], [2, 20]], 1.8) + crease([[17, 18], [10, 25], [0, 27]], 2);
/** An open palm pointing up. */
const palm = (skin, cloth) =>
  limb([['M-1 8V-10', 23], ['M-13 -18L-16.500 -39', 7.5], ['M-5 -21L-6.500 -48', 8], ['M4 -21L4.500 -47', 8], ['M12.500 -17L15 -38', 7.5], ['M9 -2Q21 -8 28 -21', 8.5], ['M-7 -14H7', 19]], skin) +
  line('M-13 -15Q-2 -19 8 -11M-11 -8Q0 -10 5 2M13 -13Q6 -8 8 3', skin[2], 1.8, 'opacity=".75"') + sleeve(cloth);
/** Short strokes that fly out of a hit: thin where they start, thick outside. */
const BURST = (rays) => part('burst', rays.map(([x, y, turn, long]) => at(x, y, turn, shape(`M-1.500 0L-3.800 ${-long}Q0 ${-long - 5} 3.800 ${-long}L1.500 0Q0 1.500 -1.500 0Z`, down([0, '#ffe79a'], [1, '#e39a2a']), 3.4))).join(''));

const PEOPLE = {
  laugh: { cloth: 'shemagh', skin: 'wheat', features: laugh, front: part('tears', drop(26, 84, 28) + drop(102, 84, -28)) },
  wow: { cloth: 'ghutra', skin: 'light', features: wow },
  sad: { cloth: 'shemagh', skin: 'tan', features: sad, front: part('tears', drop(83, 88)) },
  angry: { cloth: 'shemagh', skin: 'wheat', right: 'back', features: angry },
  think: {
    cloth: 'ghutra', skin: 'brown', features: think,
    front: part('hand', limb([['M49 119L56 109', 14], ['M52 105L45.500 92.500', 6.5], ['M60 103L74 102', 6.5], ['M61 109L74 109', 6.5], ['M61 115L71 115.500', 6]], SKINS.brown) + shape('M36.500 114Q46 116 57 122.500L55 126Q42 127 32 124Z', WHITE[0], 3.4)),
  },
};

const SADU = (x, y, turn, n, scale = 1) => at(x, y, turn, Array.from({ length: n }, (_, i) => `<path d="M${i * 9} 0l4.500-5 4.500 5-4.500 5z"/>`).join(''), scale);

const CROWN = 'M20 98L9 40L39 62L64 18L89 62L119 40L108 98Q64 110 20 98Z';
const GEM = (color) => round([[0, tint(color, 0.55)], [0.4, color], [1, tint(color, -0.5)]]);

const PICTURES = {
  clap:
    BURST([[64, 19, 0, 11], [48, 20, -28, 9], [80, 20, 28, 9]]) + part('left', at(45, 88, 13, palm(SKINS.brown, NAVY))) + part('right', at(81, 89, -13, palm(SKINS.wheat, WHITE))),
  wave:
    part('lines', line('M17 60C13 47 17 34 25 26M31 60C29 52 31 44 36 38M113 32C119 41 121 51 118 62', INK, 5)) + part('hand', at(61, 85, 8, palm(SKINS.wheat, WHITE), 1.1)),
  shake:
    BURST([[63, 38, 0, 15], [43, 42, -30, 12], [83, 42, 30, 12]]) +
    part('hands', at(10.2, 14, 0,
      part('give', at(28, 83, 70, sleeve(WHITE), 0.95) + limb([['M76 92L87 88', 9], ['M71 98L81 95.500', 8]], SKINS.wheat) + limb([['M31 81L64 71', 27]], SKINS.wheat)) +
        part('take', at(100, 83, -70, sleeve(NAVY), 0.95) +
          limb([['M97 81L83 73', 28], ['M84 64Q67 59 51 67', 10], ['M84 72Q67 69 49.500 77', 10], ['M84 81Q69 79 54 86.500', 9.5], ['M85 89Q74 88 62 94', 8.5]], SKINS.brown) +
          line('M82 62Q85.500 65 84.500 68M82 71Q85.500 74 84.500 77M82.500 80.500Q85.500 83 84.500 85.500', SKINS.brown[2], 1.8, 'opacity=".75"')) +
        part('thumb', limb([['M42 69Q50 51 72 53', 11]], SKINS.wheat) + line('M69 50.500Q73.500 50.500 73.500 54', tint(SKINS.wheat[0], 0.45), 2.4)), 0.84)),
  fire:
    part('glow', `<circle cx="64" cy="76" r="51" fill="${round([[0, '#ffb23e', 0.6], [0.5, '#ff8a2a', 0.26], [1, '#ff7a1a', 0]], 'cx=".5" cy=".5" r=".5"')}"/>`) +
    part('sparks', [[30, 34, 3.4], [97, 26, 4], [104, 48, 2.6], [22, 54, 2.4]].map(([x, y, s]) => dot(x, y, s, GOLD[0], `stroke="${INK}" stroke-width="2"`)).join('')) +
    part('flame', shape('M66 5C69 25 97 38 101 69C104 97 88 113 64 113C40 113 23 97 28 72C31 58 40 53 42 39C49 43 53 49 54 57C62 46 67 27 66 5Z', down([0, '#a3231c'], [0.4, '#d8442a'], [1, '#f0762e'])) + fill('M66 9C70 28 97 42 99 70C101 95 86 111 68 111C86 100 92 84 84 66C78 52 66 42 66 9Z', fade('#8a1f1b', 0.6)) + line('M33 73C36 61 44 55 46.500 47', '#ff9d5c', 3, 'opacity=".8"') +
      part('middle', fill('M66 40C68 57 88 66 87 87C86 103 76 111 64 111C51 111 41 103 42 88C43 76 53 73 53 62C60 64 63 69 63 74C67 65 68 53 66 40Z', down([0, '#ee7a22'], [1, '#ffc348']))) +
      part('core', fill('M65 74C66 84 77 87 76 98C75 107 70 111 64 111C57 111 52 107 52 98C53 89 62 86 65 74Z', down([0, '#ffd76a'], [0.6, '#fff3c4'], [1, '#fffbe6'])))) +
    at(64, 113, 9, shape('M-42 -6H40Q46 0 40 6H-42Z', down([0, '#d07a35'], [0.4, '#7a4a2a'], [1, '#45260f']), 3.6) + `<ellipse cx="-42" rx="4" ry="6" fill="#d9a66c" stroke="${INK}" stroke-width="3"/>` + line('M-28 -1H-8M4 2H26', '#4c2a16', 1.8)) +
    at(64, 113, -9, shape('M42 -6H-40Q-46 0 -40 6H42Z', down([0, '#e08a3e'], [0.4, '#8d5833'], [1, '#4f2c14']), 3.6) + `<ellipse cx="42" rx="4" ry="6" fill="#e4b57d" stroke="${INK}" stroke-width="3"/>` + line('M28 -1H6M-6 2H-28', '#5a3219', 1.8)),
  hurry: part('glass',
    shape('M32 20H96C96 48 77 54 71 64C77 74 96 80 96 108H32C32 80 51 74 57 64C51 54 32 48 32 20Z', across([[0, '#f4fdfb'], [0.35, '#cfe4e0'], [0.8, '#93b5b4'], [1, '#c4dcd8']])) +
      part('sand-top', fill('M39.500 38H88.500C84 51 70 55 66 63H62C58 55 44 51 39.500 38Z', across([[0, '#ffd975'], [0.45, GOLD[0]], [1, '#a9691a']])) + `<ellipse cx="64" cy="38.500" rx="24" ry="2.600" fill="#ffe9a8"/>`) +
      part('stream', line('M64 62V92', GOLD[1], 3)) + part('sand-low', fill('M36 106C39 94 53 92 64 83C75 92 89 94 92 106Z', across([[0, '#ffd975'], [0.45, GOLD[0]], [1, '#a9691a']]))) +
      line('M41 28C42 40 48 46 54 51M42 98C43 90 48 85 53 81', '#fff', 3.4, 'opacity=".85"') + line('M32 20C32 48 51 54 57 64C51 74 32 80 32 108M96 20C96 48 77 54 71 64C77 74 96 80 96 108') +
      [7, 105].map((y) => shape(`M25 ${y}H103Q107 ${y + 8} 103 ${y + 16}H25Q21 ${y + 8} 25 ${y}Z`, down([0, '#c98a52'], [0.35, '#935d35'], [1, '#54301a'])) + fill(`M27 ${y + 2.500}H101V${y + 6}H27Z`, '#bd8351') + soft(`M80 ${y + 2}H102Q105 ${y + 8} 102 ${y + 14}H80Z`, '#4c2a16', 0.45)).join('')),
  coffee:
    part('steam', line('M13 71C7 64 18 59 12 51M25 68C20 62 30 57 24 48', INK, 6.6) + line('M13 71C7 64 18 59 12 51M25 68C20 62 30 57 24 48', '#fff6e2', 3)) +
    part('stream', line('M41 47C35 56 33 70 33 88', INK, 7) + line('M41 47C35 56 33 70 33 88', '#b0742f', 3.4)) +
    part('dallah', at(82, 66, -9,
      line('M15 -18C38 -24 42 6 17 27', INK, 11) + line('M15 -18C38 -24 42 6 17 27', GOLD[1], 4.6) +
        shape('M-8 8C-22 8 -28 -4 -31 -15C-34 -22 -40 -25 -47 -24C-42 -36 -26 -38 -18 -28C-14 -22 -13 -20 -9 -19Z', BRASS, 3.6) +
        shape('M-13 -18H15C11 -10 9 -5 11 0C20 7 27 18 25 29C23 37 18 40 19 46H-18C-17 40 -22 37 -24 29C-26 18 -19 7 -9 0C-7 -5 -9 -10 -13 -18Z', BRASS) +
        line('M-14 13C-19 20 -19 26 -17 31M-28 -28C-24 -28 -22 -24 -20 -19', GOLD[2], 3.4) +
        shape('M-15 -18C-14 -29 -6 -35 1 -41C8 -35 16 -29 17 -18Z', BRASS, 3.6) + shape('M1 -56C5 -52 5 -47 1 -41C-3 -47 -3 -52 1 -56Z', GOLD[0], 3) +
        line('M-9 0H11M-24 27C-8 32 10 32 25 27', INK, 2) + line('M-17 -18H19', INK, 4.6))) +
    part('cup', shape('M10 85H54C54 103 47 112 42 115V121H22V115C17 112 10 103 10 85Z', across([[0, '#efe3d0'], [0.25, '#fffefa'], [0.6, WHITE[0]], [1, '#b9a68c']])) +
      fill('M12.500 95C24 99 40 99 51.500 95L49 104C39 107 25 107 15 104Z', across([[0, '#a93430'], [0.3, '#dc5a4c'], [1, '#8a2525']])) + `<path d="M20 101l4.500-4.500 4.500 5-4.500 3.500zM30 102l4.500-4 4.500 3.500-4.500 4zM40 101l4-4 3.500 3-3.500 4z" fill="${GOLD[2]}"/>` + `<ellipse cx="32" cy="85" rx="22" ry="6" fill="${round([[0, '#d99a4c'], [0.6, '#a8692a'], [1, '#6e3d14']])}" stroke="${INK}" stroke-width="4"/>` + line('M20 84Q26 81.500 33 82', '#e0a55c', 2)),
  heart: part('heart',
    shape('M64 118C30 94 7 73 9 44C11 21 30 10 46 14C56 17 62 25 64 31C66 25 72 17 82 14C98 10 117 21 119 44C121 73 98 94 64 118Z', round([[0, '#ff9a80'], [0.24, '#ea5a48'], [0.58, '#c9382f'], [1, '#7f1a20']], 'cx=".3" cy=".26" r=".86"'), 4.4) +
      line('M110 62C103 78 88 92 70 106', '#ff8d74', 4, 'opacity=".5"') + line('M23.500 49C22 36 30 26.500 42 26', '#fff1e6', 7, 'opacity=".88"') + dot(25.5, 60.5, 3.6, '#fff1e6', 'opacity=".88"')),
  crown: part('crown',
    shape('M24 44Q64 30 104 44V70H24Z', RED[1], 3.6) + shape(CROWN, BRASS) +
      fill('M20 78L108 78L106 98Q64 108 21 98Z', fade('#7d420e', 0.5, 'x1="0" y1="0" x2="0" y2="1"')) + line('M16 52L23 90M58 38L43 66', GOLD[2], 3.4) +
      shape('M19 96Q64 109 109 96L108 113Q64 126 20 113Z', BRASS) + line('M23 101Q64 112.500 105 101', '#ffeeb0', 1.800, 'opacity=".8"') +
      [[36, 109], [64, 112.5], [92, 109]].map(([x, y], i) => dot(x, y, 4.6, GEM(i === 1 ? '#3d8578' : RED[0]), `stroke="${INK}" stroke-width="2.600"`) + dot(x - 1.4, y - 1.4, 1.3, '#fff')).join('') +
      shape('M64 64L75 78L64 92L53 78Z', '#3d8578', 3.4) + fill('M64 67L56 78H64Z', '#a9dccc') + fill('M64 67L72 78H64Z', '#5fa897') + fill('M64 89L72 78H64Z', '#215349') +
      [[9, 37, 6.5], [119, 37, 6.5], [64, 14, 8]].map(([x, y, s]) => dot(x, y, s, GEM(RED[0]), `stroke="${INK}" stroke-width="3.600"`) + dot(x - 2, y - 2.200, 1.8, '#fff')).join('') +
      `<clipPath id="crown-cut"><path d="${CROWN}"/></clipPath><g clip-path="url(#crown-cut)">${part('shine', fill('M-58 10H-26L-50 112H-82Z', across([[0.2, '#fff6cf', 0], [0.5, '#fff6cf', 0.8], [0.8, '#fff6cf', 0]], 'x1="0" y1="0" x2="1" y2="0"')))}</g>`) +
    part('glint', `<path d="M96 14Q98 22 106 24Q98 26 96 34Q94 26 86 24Q94 22 96 14ZM28 18Q29.500 23 35 24.500Q29.500 26 28 31Q26.500 26 21 24.500Q26.500 23 28 18Z" fill="#fff6d8" stroke="${INK}" stroke-width="2.400"/>`),
  party:
    part('paper',
      line('M62 60C62 44 76 40 74 20', INK, 11) + line('M62 60C62 44 76 40 74 20', '#5f9a8b', 5.4) + line('M74 68C90 68 94 54 114 58', INK, 11) + line('M74 68C90 68 94 54 114 58', RED[0], 5.4) +
        shape('M96 14L108 11L110 24L99 27Z', GOLD[0], 3.4) + shape('M42 14L54 11L55 23L45 26Z', RED[0], 3.4) + shape('M102 80L114 82L111 94L100 91Z', '#5f9a8b', 3.4) + dot(93, 41, 4.6, '#fff6e2', `stroke="${INK}" stroke-width="3"`) + dot(31, 34, 4, GOLD[0], `stroke="${INK}" stroke-width="3"`)) +
    part('cone', shape('M9 120L38 47C58 52 77 71 83 91Z', GOLD[0]) + fill('M31 65L64 98L50 104L25.500 79.500ZM20 93L36 109L25 113.500L14.500 106.500Z', RED[0]) + fill('M9 120L38 47C58 52 77 71 83 91Z', across([[0.2, '#fff', 0.4], [0.42, '#fff', 0], [0.55, '#4a120e', 0], [1, '#4a120e', 0.6]], 'x1=".1" y1=".2" x2=".75" y2=".85"')) +
      `<g fill="#fff3d6">${SADU(31, 75, 45, 3, 0.95)}</g>` + line('M31 65L64 98M25.500 79.500L50 104M20 93L36 109', INK, 1.8) + line('M9 120L38 47C58 52 77 71 83 91Z', INK, 4) +
      `<ellipse cx="60.500" cy="69" rx="10" ry="30" transform="rotate(-45 60.500 69)" fill="${across([[0, '#2c0807'], [1, '#8d2a25']], 'x1="0" y1="0" x2="1" y2="0"')}" stroke="${INK}" stroke-width="4"/>`),
};
for (const [name, look] of Object.entries(PEOPLE)) PICTURES[name] = person({ ...look, name });

// In a small picture the checks melt into a calm red
const SMALL = '<style>@media(max-width:64px){.k{opacity:.3}.p{fill:#d3706b}}</style>';
/** The parts that come and go. `<name>.svg#solid` leaves them out: that one is the shadow. */
const LOOSE = ['burst', 'paper', 'sparks', 'glow', 'lines', 'glint', 'steam', 'tears'];
fs.mkdirSync(OUT, { recursive: true });
for (const [name, body] of Object.entries(PICTURES)) {
  const used = [...LIGHTS].filter(([, l]) => body.includes(`url(#${l.id})`));
  const loose = LOOSE.filter((n) => body.includes(`class="e-${n}"`)).map((n) => `#solid:target .e-${n}`);
  const lights = (loose.length ? `<style>${loose.join()}{display:none}</style>` : '') + (used.length ? `<defs>${used.map(([text, l]) => `<${l.kind}Gradient id="${l.id}" ${text}`).join('')}</defs>` : '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" id="solid" class="e-${name}" stroke-linejoin="round" stroke-linecap="round">${body.includes('class="k"') ? SMALL : ''}${lights}${body}</svg>\n`;
  fs.writeFileSync(new URL(`${name}.svg`, OUT), svg.replace(/(\.\d)00\b/g, '$1'));
}
console.log(`${Object.keys(PICTURES).length} emotes`);
